import type { Database } from "bun:sqlite"
import { randomUUID } from "node:crypto"

// Structured findings: what a specialist hands back, as records rather than as a paragraph.
//
// Agents that only exchange natural-language summaries cannot be reconciled: two summaries that disagree are two paragraphs, and the orchestrator has to notice by reading. A finding has a subject (what it is
// about), a kind (cause, remedy, risk...), a claim, a status that says what kind of knowledge it is, and EVIDENCE it can be traced to. That is enough for code to do the parts that should not depend on a
// model's attention: refuse a claim that says "observed" and shows nothing, group the findings by what they are about, and say when two specialists disagree.
//
// The statuses are the reference project's separation of what was observed, what was inferred and what is unknown, plus the two ends of a lifecycle:
//   observed    seen directly (a command's output, a record): needs evidence of a command, a record or a file
//   inferred    concluded from other findings or evidence: needs evidence (which may be other findings)
//   validated   a person confirmed it. A model cannot set this (the review script can)
//   rejected    shown wrong; kept, so the same claim is not made again as if new
//   deprecated  was true, no longer is (superseded)
export const STATUSES = ["observed", "inferred", "validated", "rejected", "deprecated"] as const
export type Status = (typeof STATUSES)[number]
export const KINDS = ["cause", "impact", "remedy", "risk", "cost", "constraint", "observation"] as const
export type Kind = (typeof KINDS)[number]
export const EVIDENCE_TYPES = ["command", "record", "file", "finding", "metric"] as const
export type Evidence = { type: (typeof EVIDENCE_TYPES)[number]; ref: string; observed_at?: string; excerpt?: string }

export type Finding = {
  id: string
  ts: string
  session_id: string
  agent: string
  subject: string
  kind: Kind
  claim: string
  status: Status
  stated_confidence: "low" | "medium" | "high"
  evidence: Evidence[]
  could_not_check: string[]
  superseded_by: string
  note: string
}

const CLAIM_MAX = 600
const EXCERPT_MAX = 300
const REF_MAX = 400

export function ensureSchema(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS finding (
    id TEXT PRIMARY KEY, ts TEXT NOT NULL, session_id TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL, kind TEXT NOT NULL, claim TEXT NOT NULL, status TEXT NOT NULL,
    stated_confidence TEXT NOT NULL DEFAULT 'medium', evidence TEXT NOT NULL DEFAULT '[]', could_not_check TEXT NOT NULL DEFAULT '[]',
    superseded_by TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    CHECK (status IN ('observed','inferred','validated','rejected','deprecated')),
    CHECK (kind IN ('cause','impact','remedy','risk','cost','constraint','observation'))
  );
  CREATE INDEX IF NOT EXISTS finding_subject_idx ON finding(subject, kind);
  CREATE INDEX IF NOT EXISTS finding_ts_idx ON finding(ts);`)
}

export type Input = { subject: unknown; kind: unknown; claim: unknown; status?: unknown; evidence?: unknown; could_not_check?: unknown; stated_confidence?: unknown }

export class FindingError extends Error {
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(`finding rejected (${field}): ${message}`)
  }
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")

/** Validates one finding at the boundary. Anything that does not fit is refused with the field and the reason, never repaired silently. */
export function parse(input: Input): Omit<Finding, "id" | "ts" | "session_id" | "agent" | "superseded_by" | "note"> {
  const subject = text(input.subject)
  if (!subject) throw new FindingError("subject", "what is this about? name the object, e.g. Deployment/llm-serving or namespace/demo")
  if (subject.length > 200) throw new FindingError("subject", "more than 200 characters")
  const kind = text(input.kind) as Kind
  if (!KINDS.includes(kind)) throw new FindingError("kind", `one of ${KINDS.join(", ")}`)
  const claim = text(input.claim)
  if (claim.length < 8) throw new FindingError("claim", "state the claim in a sentence")
  if (claim.length > CLAIM_MAX) throw new FindingError("claim", `more than ${CLAIM_MAX} characters: one claim per finding`)
  const status = (text(input.status) || "observed") as Status
  if (status !== "observed" && status !== "inferred") throw new FindingError("status", "an agent records observed or inferred; validated is a person's decision, rejected and deprecated are set by settle")
  const confidence = (text(input.stated_confidence) || "medium") as Finding["stated_confidence"]
  if (!["low", "medium", "high"].includes(confidence)) throw new FindingError("stated_confidence", "low, medium or high (what the agent says it is; it is not a measure of correctness)")

  const raw = input.evidence === undefined ? [] : input.evidence
  if (!Array.isArray(raw)) throw new FindingError("evidence", "a list of {type, ref}")
  const evidence = raw.map((item, i): Evidence => {
    const e = item as Record<string, unknown>
    const type = text(e?.type) as Evidence["type"]
    if (!EVIDENCE_TYPES.includes(type)) throw new FindingError(`evidence[${i}].type`, `one of ${EVIDENCE_TYPES.join(", ")}`)
    const ref = text(e?.ref)
    if (!ref) throw new FindingError(`evidence[${i}].ref`, "the command that was run, the record id, the file path, the finding id or the metric query")
    if (ref.length > REF_MAX) throw new FindingError(`evidence[${i}].ref`, `more than ${REF_MAX} characters`)
    const observed = text(e?.observed_at)
    if (observed && Number.isNaN(Date.parse(observed))) throw new FindingError(`evidence[${i}].observed_at`, "not a timestamp")
    const excerpt = text(e?.excerpt).slice(0, EXCERPT_MAX)
    return { type, ref, ...(observed ? { observed_at: new Date(observed).toISOString() } : {}), ...(excerpt ? { excerpt } : {}) }
  })
  // a claim that says it was observed and shows nothing is the failure this module exists to refuse
  if (status === "observed" && !evidence.some((e) => e.type === "command" || e.type === "record" || e.type === "file" || e.type === "metric"))
    throw new FindingError("evidence", "an observed claim must show what was observed: the command, the record, the file or the metric. If you only concluded it, record it as inferred")
  if (status === "inferred" && !evidence.length) throw new FindingError("evidence", "an inferred claim must say what it was inferred from (other findings, a command, a record)")

  const couldNot = input.could_not_check === undefined ? [] : input.could_not_check
  if (!Array.isArray(couldNot) || couldNot.some((x) => typeof x !== "string")) throw new FindingError("could_not_check", "a list of strings: what you did not or could not check")
  return { subject, kind, claim, status, stated_confidence: confidence, evidence, could_not_check: (couldNot as string[]).map((x) => x.trim()).filter(Boolean).slice(0, 10) }
}

const row = (r: Record<string, unknown>): Finding => ({ ...(r as unknown as Finding), evidence: JSON.parse(String(r.evidence ?? "[]")), could_not_check: JSON.parse(String(r.could_not_check ?? "[]")) })

export function record(db: Database, who: { session_id: string; agent: string }, input: Input, now = new Date()): Finding {
  ensureSchema(db)
  const parsed = parse(input)
  // the same agent saying the same thing about the same subject twice is one finding, not two: the second call returns the first
  const twin = db.query("SELECT * FROM finding WHERE subject = ? AND kind = ? AND claim = ? AND agent = ? AND session_id = ? AND status IN ('observed','inferred')").get(parsed.subject, parsed.kind, parsed.claim, who.agent, who.session_id) as Record<string, unknown> | null
  if (twin) return row(twin)
  const id = `F-${randomUUID().slice(0, 8)}`
  db.query("INSERT INTO finding (id, ts, session_id, agent, subject, kind, claim, status, stated_confidence, evidence, could_not_check) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(
    id, now.toISOString(), who.session_id, who.agent, parsed.subject, parsed.kind, parsed.claim, parsed.status, parsed.stated_confidence, JSON.stringify(parsed.evidence), JSON.stringify(parsed.could_not_check),
  )
  return row(db.query("SELECT * FROM finding WHERE id = ?").get(id) as Record<string, unknown>)
}

export type Query = { subject?: string; sinceMinutes?: number; agent?: string; includeClosed?: boolean }

export function list(db: Database, q: Query = {}, now = new Date()): Finding[] {
  ensureSchema(db)
  const since = new Date(now.getTime() - (q.sinceMinutes ?? 180) * 60_000).toISOString()
  const rows = db.query(`SELECT * FROM finding WHERE ts >= ? ${q.includeClosed ? "" : "AND status NOT IN ('rejected','deprecated')"} ${q.subject ? "AND subject = ?" : ""} ${q.agent ? "AND agent = ?" : ""} ORDER BY subject, kind, ts`).all(...[since, ...(q.subject ? [q.subject] : []), ...(q.agent ? [q.agent] : [])]) as Record<string, unknown>[]
  return rows.map(row)
}

export type Conflict = { subject: string; kind: Kind; claims: { id: string; agent: string; claim: string; status: Status }[] }

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

/**
 * Findings about the same subject and kind that say different things. Different claims by different agents are the case that needs a decision; the same agent revising itself, or two agents saying the same thing in different
 * words that normalise equal, are not. This does not decide who is right (that is the orchestrator's and the evidence's job); it makes sure the disagreement is SEEN.
 */
export function conflicts(findings: Finding[]): Conflict[] {
  const groups = new Map<string, Finding[]>()
  for (const f of findings) {
    if (f.kind === "observation" || f.status === "rejected" || f.status === "deprecated") continue
    const key = `${f.subject}\u0000${f.kind}`
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  const out: Conflict[] = []
  for (const group of groups.values()) {
    const distinct = new Map(group.map((f) => [norm(f.claim), f]))
    const agents = new Set(group.map((f) => f.agent))
    if (distinct.size < 2 || agents.size < 2) continue
    out.push({ subject: group[0]!.subject, kind: group[0]!.kind, claims: [...distinct.values()].map((f) => ({ id: f.id, agent: f.agent, claim: f.claim, status: f.status })) })
  }
  return out
}

/** Shows a finding as a line a model can read and cite: id, who, what kind of knowledge, the claim, and what it rests on. */
export function renderFinding(f: Finding): string {
  const ev = f.evidence.map((e) => `${e.type}: ${e.ref.slice(0, 110)}${e.observed_at ? ` @${e.observed_at.slice(11, 19)}Z` : ""}`).join(" | ")
  const missing = f.could_not_check.length ? `\n      could not check: ${f.could_not_check.join("; ")}` : ""
  return `  ${f.id} [${f.status}] ${f.agent || "?"}: ${f.claim}\n      evidence: ${ev || "none"}${missing}`
}

export function render(findings: Finding[], found: Conflict[]): string {
  if (!findings.length) return "No findings recorded in this window."
  const by = new Map<string, Finding[]>()
  for (const f of findings) by.set(`${f.subject} / ${f.kind}`, [...(by.get(`${f.subject} / ${f.kind}`) ?? []), f])
  const parts = [...by].map(([title, items]) => `${title}\n${items.map(renderFinding).join("\n")}`)
  const head = found.length ? `NEEDS RECONCILIATION (${found.length}): specialists disagree about ${found.map((c) => `${c.subject} (${c.kind})`).join(", ")}. Resolve each from the evidence, say which finding you take and why, and settle the other.\n\n` : ""
  return `${head}${parts.join("\n\n")}`
}

/** Closes a finding that was shown wrong or replaced. An agent can reject or supersede; it cannot validate. */
export function settle(db: Database, id: string, outcome: "rejected" | "deprecated", note: string, supersededBy = ""): Finding {
  ensureSchema(db)
  const had = db.query("SELECT * FROM finding WHERE id = ?").get(id) as Record<string, unknown> | null
  if (!had) throw new FindingError("id", `no finding ${id}`)
  if (!text(note)) throw new FindingError("note", "say why: a closed finding without a reason cannot be told from a deleted one")
  if (supersededBy) {
    const other = db.query("SELECT id FROM finding WHERE id = ?").get(supersededBy)
    if (!other) throw new FindingError("superseded_by", `no finding ${supersededBy}`)
  }
  db.query("UPDATE finding SET status = ?, note = ?, superseded_by = ? WHERE id = ?").run(outcome, text(note).slice(0, 400), supersededBy, id)
  return row(db.query("SELECT * FROM finding WHERE id = ?").get(id) as Record<string, unknown>)
}

/** A person's confirmation (the review script): the only way to `validated`. */
export function validate(db: Database, id: string, by: string): Finding {
  ensureSchema(db)
  const r = db.query("UPDATE finding SET status = 'validated', note = ? WHERE id = ? AND status IN ('observed','inferred')").run(`confirmed by ${by}`, id)
  if (!r.changes) throw new FindingError("id", `no open finding ${id} to validate`)
  return row(db.query("SELECT * FROM finding WHERE id = ?").get(id) as Record<string, unknown>)
}
