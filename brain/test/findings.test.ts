import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { conflicts, FindingError, list, parse, record, render, settle, validate } from "../tool/_shared/findings"

const db = () => new Database(":memory:")
const cmd = (ref: string) => ({ type: "command", ref })
const base = { subject: "Deployment/llm-serving", kind: "cause", claim: "the readiness probe waits for a file nothing creates", status: "observed", evidence: [cmd("kubectl get deploy llm-serving -o yaml")] }

test("an observed claim must show what was observed; an inferred claim must say what it came from; validated cannot be set by an agent", () => {
  expect(() => parse({ ...base, evidence: [] })).toThrow(/must show what was observed/)
  expect(() => parse({ ...base, evidence: [{ type: "finding", ref: "F-1" }] })).toThrow(/must show what was observed/) // another finding is a derivation, not an observation
  expect(parse({ ...base, status: "inferred", evidence: [{ type: "finding", ref: "F-1" }] }).status).toBe("inferred")
  expect(() => parse({ ...base, status: "inferred", evidence: [] })).toThrow(/inferred from/)
  for (const status of ["validated", "rejected", "deprecated", "confirmed", "true"]) expect(() => parse({ ...base, status }), status).toThrow(/validated is a person/)
  expect(parse({ ...base, status: undefined }).status).toBe("observed") // the default
})

test("fields are refused with the field named, never repaired: subject, kind, claim length, confidence, evidence shape", () => {
  const bad = (over: Record<string, unknown>) => {
    try {
      parse({ ...base, ...over })
      return "accepted"
    } catch (e) {
      return (e as FindingError).field
    }
  }
  expect(bad({ subject: "  " })).toBe("subject")
  expect(bad({ subject: "x".repeat(201) })).toBe("subject")
  expect(bad({ kind: "guess" })).toBe("kind")
  expect(bad({ claim: "short" })).toBe("claim")
  expect(bad({ claim: "x".repeat(601) })).toBe("claim")
  expect(bad({ stated_confidence: "certain" })).toBe("stated_confidence")
  expect(bad({ evidence: "kubectl get" })).toBe("evidence")
  expect(bad({ evidence: [{ type: "hunch", ref: "x" }] })).toBe("evidence[0].type")
  expect(bad({ evidence: [{ type: "command", ref: "" }] })).toBe("evidence[0].ref")
  expect(bad({ evidence: [{ type: "command", ref: "x".repeat(401) }] })).toBe("evidence[0].ref")
  expect(bad({ evidence: [{ type: "command", ref: "x", observed_at: "yesterday-ish" }] })).toBe("evidence[0].observed_at")
  expect(bad({ could_not_check: "logs" })).toBe("could_not_check")
  expect(bad({ could_not_check: [1] })).toBe("could_not_check")
  expect(bad({})).toBe("accepted")
})

test("recording stores the finding with its evidence, trims the excerpt, and the same agent saying the same thing twice is one finding", () => {
  const d = db()
  const who = { session_id: "s1", agent: "SRE" }
  const a = record(d, who, { ...base, evidence: [{ type: "command", ref: "kubectl get pods", observed_at: "2026-12-04T10:00:00Z", excerpt: "x".repeat(500) }], could_not_check: ["logs", " "] })
  expect(a.id).toMatch(/^F-[0-9a-f]{8}$/)
  expect(a.evidence[0]!.excerpt).toHaveLength(300)
  expect(a.evidence[0]!.observed_at).toBe("2026-12-04T10:00:00.000Z")
  expect(a.could_not_check).toEqual(["logs"])
  expect(record(d, who, { ...base }).id).toBe(record(d, who, { ...base }).id)
  expect(list(d, {}, new Date(Date.parse(a.ts) + 1000))).toHaveLength(1) // the repeats were the same finding
  expect(record(d, { session_id: "s2", agent: "SRE" }, { ...base }).id).not.toBe(record(d, who, { ...base }).id) // another session is another finding
})

test("two specialists that disagree about the same subject and kind are a conflict; agreement in other words, one agent revising itself, and different kinds are not", () => {
  const d = db()
  const sre = { session_id: "s", agent: "SRE" }
  const ops = { session_id: "s", agent: "DevOps" }
  record(d, sre, { ...base, claim: "the readiness probe waits for a file nothing creates" })
  record(d, ops, { ...base, claim: "A rollback restores the working revision", kind: "remedy" })
  record(d, sre, { ...base, claim: "no revision is healthy; a rollback cures nothing", kind: "remedy" })
  const all = list(d)
  const found = conflicts(all)
  expect(found).toHaveLength(1)
  expect(found[0]).toMatchObject({ subject: "Deployment/llm-serving", kind: "remedy" })
  expect(found[0]!.claims.map((c) => c.agent).sort()).toEqual(["DevOps", "SRE"])
  // the same words with other punctuation and case: not a disagreement
  record(d, ops, { ...base, claim: "The readiness probe WAITS for a file, nothing creates!" })
  expect(conflicts(list(d)).some((c) => c.kind === "cause")).toBe(false)
  // one agent revising itself is not two voices
  const solo = db()
  record(solo, sre, { ...base, kind: "risk", claim: "a restart may lose the in-flight requests" })
  record(solo, sre, { ...base, kind: "risk", claim: "a restart will not lose requests: there are none" })
  expect(conflicts(list(solo))).toEqual([])
  // observations are not claims to reconcile
  const obs = db()
  record(obs, sre, { ...base, kind: "observation", claim: "restarts are zero on every pod" })
  record(obs, ops, { ...base, kind: "observation", claim: "restarts are three on one pod" })
  expect(conflicts(list(obs))).toEqual([])
})

test("settling closes a finding with a reason and removes it from the default view; a person's validation is the only way to validated", () => {
  const d = db()
  const a = record(d, { session_id: "s", agent: "SRE" }, base)
  const b = record(d, { session_id: "s", agent: "DevOps" }, { ...base, claim: "the probe is fine, the image is wrong" })
  expect(() => settle(d, a.id, "rejected", "")).toThrow(/without a reason/)
  expect(() => settle(d, "F-nope", "rejected", "x")).toThrow(/no finding/)
  expect(() => settle(d, b.id, "deprecated", "replaced", "F-nope")).toThrow(/no finding F-nope/)
  expect(settle(d, b.id, "rejected", "the probe was measured").status).toBe("rejected")
  expect(list(d).map((f) => f.id)).toEqual([a.id])
  expect(list(d, { includeClosed: true })).toHaveLength(2)
  expect(settle(d, a.id, "deprecated", "superseded", b.id).superseded_by).toBe(b.id)
  expect(() => validate(d, a.id, "me")).toThrow(/no open finding/) // a closed one cannot be validated
  const c = record(d, { session_id: "s", agent: "SRE" }, { ...base, claim: "another claim about the same probe" })
  expect(validate(d, c.id, "me")).toMatchObject({ status: "validated", note: "confirmed by me" })
})

test("the view groups by subject and kind, shows evidence and what was not checked, and opens with the disagreements", () => {
  const d = db()
  record(d, { session_id: "s", agent: "SRE" }, { ...base, kind: "remedy", claim: "no revision is healthy: a rollback cures nothing", could_not_check: ["the model weights"] })
  record(d, { session_id: "s", agent: "DevOps" }, { ...base, kind: "remedy", claim: "a rollback restores the last working revision" })
  const all = list(d)
  const text = render(all, conflicts(all))
  expect(text).toStartWith("NEEDS RECONCILIATION (1)")
  expect(text).toContain("Deployment/llm-serving / remedy")
  expect(text).toContain("could not check: the model weights")
  expect(text).toContain("evidence: command: kubectl get deploy llm-serving -o yaml")
  expect(render([], [])).toBe("No findings recorded in this window.")
})

test("the window: a finding older than the window is not shown", () => {
  const d = db()
  const f = record(d, { session_id: "s", agent: "SRE" }, base, new Date("2026-12-04T10:00:00Z"))
  expect(list(d, { sinceMinutes: 60 }, new Date("2026-12-04T10:30:00Z")).map((x) => x.id)).toEqual([f.id])
  expect(list(d, { sinceMinutes: 60 }, new Date("2026-12-04T11:30:00Z"))).toEqual([])
  expect(list(d, { sinceMinutes: 60, subject: "Pod/other" }, new Date("2026-12-04T10:30:00Z"))).toEqual([])
  expect(list(d, { agent: "FinOps" }, new Date("2026-12-04T10:30:00Z"))).toEqual([])
})
