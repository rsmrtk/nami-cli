import { Database } from "bun:sqlite"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

// Read side of nami's own books for the sidebar and /brain. The writer is brain/plugin/session-log.ts; the table is
// created there (brain/tool/_shared/sessions.ts). Read-only here, and every call is safe: no database is not an error.
export type SessionRow = { id: string; num: number; title: string; started_at: string; last_at: string; agent: string; steps: number; denied: number; redacted: number; last_denied: string }
export type GuardEventRow = { id: number; ts: string; kind: "redacted" | "denied" | "repair"; tool: string; label: string; detail: string }
export type IncidentRow = { id: string; num: number; title: string; status: string; severity: string; confirmed: number }

const file = () => process.env.HM_INCIDENTS_DB ?? path.join(process.env.HM_DATA_DIR ?? path.join(os.homedir(), ".local", "share", "hm"), "incidents.db")

function read<T>(run: (db: Database) => T, fallback: T): T {
  try {
    if (!existsSync(file())) return fallback
    const db = new Database(file(), { readonly: true })
    try {
      return run(db)
    } finally {
      db.close()
    }
  } catch {
    return fallback
  }
}

export const sessionId = (n: number) => `S-${String(n).padStart(4, "0")}`
export const incidentId = (n: number) => `INC-${String(n).padStart(4, "0")}`

export const sessions = (limit = 30) => read((db) => db.query("SELECT * FROM session_log ORDER BY num DESC LIMIT ?").all(limit) as SessionRow[], [])
export const sessionByRef = (id: string) => read((db) => (db.query("SELECT * FROM session_log WHERE id = ?").get(id) as SessionRow | null) ?? undefined, undefined)
// What the guards caught in one session, newest first (table written by brain/tool/_shared/sessions.ts; none yet is fine).
export const guardEvents = (session_id: string, limit = 50) =>
  read((db) => db.query("SELECT id,ts,kind,tool,label,detail FROM guard_event WHERE session_id = ? ORDER BY id DESC LIMIT ?").all(session_id, limit) as GuardEventRow[], [])
export const incidents = (limit = 30) => read((db) => db.query("SELECT id,num,title,status,severity,confirmed FROM incident ORDER BY num DESC LIMIT ?").all(limit) as IncidentRow[], [])

export const brainStats = () =>
  read(
    (db) => {
      const n = (sql: string) => (db.query(sql).get() as { n: number }).n
      const active = db.query("SELECT i.num,i.title,i.severity,i.status FROM meta m JOIN incident i ON i.id = m.value WHERE m.key = 'active_incident' AND i.status != 'resolved'").get() as { num: number; title: string; severity: string; status: string } | null
      return { active: active ?? undefined, todos: n("SELECT COUNT(*) AS n FROM todo WHERE done = 0"), silver: n("SELECT COUNT(*) AS n FROM knowledge WHERE tier = 'silver'") }
    },
    { active: undefined as undefined | { num: number; title: string; severity: string; status: string }, todos: 0, silver: 0 },
  )

/**
 * What the agents of this machine have handed each other in the last three hours (the `finding` table, written by brain/tool/_shared/findings.ts; none yet is fine). Counts only: whether two of them
 * DISAGREE is decided in one place (findings.ts, with its normalisation), and this does not repeat that logic: the sidebar says how many findings there are and that the asker should read them.
 */
export type FindingStats = { total: number; observed: number; inferred: number; agents: number; withoutEvidence: number }
export const findingStats = (sinceMinutes = 180, now = Date.now()): FindingStats =>
  read(
    (db) => {
      if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'finding'").get()) return { total: 0, observed: 0, inferred: 0, agents: 0, withoutEvidence: 0 }
      const since = new Date(now - sinceMinutes * 60_000).toISOString()
      const r = db
        .query("SELECT COUNT(*) AS total, SUM(status = 'observed') AS observed, SUM(status = 'inferred') AS inferred, COUNT(DISTINCT agent) AS agents, SUM(evidence = '[]') AS none FROM finding WHERE ts >= ? AND status IN ('observed','inferred')")
        .get(since) as { total: number; observed: number | null; inferred: number | null; agents: number; none: number | null }
      return { total: r.total, observed: r.observed ?? 0, inferred: r.inferred ?? 0, agents: r.agents, withoutEvidence: r.none ?? 0 }
    },
    { total: 0, observed: 0, inferred: 0, agents: 0, withoutEvidence: 0 },
  )

/**
 * Change plans of a project (`.naki/plans/*.json`, written by brain/tool/_shared/plans.ts): how many wait for a person, and how many are approved and still valid. Counts only; deciding
 * is done in a terminal (`bun brain/script/plan.ts approve <id>`), never here.
 */
export type PlanStats = { pending: number; approved: number }
export function planStats(directory: string, now = Date.now()): PlanStats {
  const dir = path.join(directory, ".naki", "plans")
  try {
    return readdirSync(dir)
      .filter((f) => /^plan-[0-9a-f]{8}\.json$/.test(f))
      .reduce<PlanStats>(
        (total, f) => {
          try {
            const plan = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as { status?: string; expires_at?: string }
            if (plan.status === "pending") total.pending++
            else if (plan.status === "approved" && plan.expires_at && Date.parse(plan.expires_at) > now) total.approved++
          } catch {}
          return total
        },
        { pending: 0, approved: 0 },
      )
  } catch {
    return { pending: 0, approved: 0 }
  }
}

// the kube-context kubectl is using now, read from the kubeconfig (no process is started)
export function kubeContext(): string {
  try {
    const f = process.env.KUBECONFIG?.split(":")[0] ?? path.join(os.homedir(), ".kube", "config")
    return /^current-context:\s*(\S+)/m.exec(readFileSync(f, "utf8"))?.[1]?.replace(/^["']|["']$/g, "") ?? ""
  } catch {
    return ""
  }
}

/**
 * What stands between a forgotten --context and the cluster the shell points at. "guarded" when the context looks like production AND the context guard is installed and not switched off;
 * "open" when it looks like production and nothing stops a bare command; undefined when there is nothing to say. Read from the plugin directory and the environment: no process is started.
 */
export function contextProtection(context: string): "guarded" | "open" | undefined {
  const patterns = process.env.NAMI_PROTECTED_CONTEXTS !== undefined ? process.env.NAMI_PROTECTED_CONTEXTS.split(",").map((x) => x.trim()).filter(Boolean) : ["prod", "^arn:aws:", "^gke_", "^aks-"]
  if (!context || !patterns.some((p) => { try { return new RegExp(p, "i").test(context) } catch { return false } })) return undefined
  const installed = (() => {
    try {
      return readFileSync(path.join(os.homedir(), ".config", "nami", "plugin", "context-guard.ts"), "utf8").length > 0
    } catch {
      return false
    }
  })()
  return installed && process.env.NAMI_ALLOW_IMPLICIT_CONTEXT !== "1" ? "guarded" : "open"
}

// ---- one incident in full, for the Brain pop-up (read-only) ----------------------------------------------------------------------------
export type IncidentFull = { num: number; title: string; status: string; severity: string; context: string; namespace: string; opened_at: string; closed_at: string | null; opened_by: string; root_cause: string; summary: string; confirmed: number; events: { ts: string; kind: string; actor: string; text: string; target: string }[]; todos: { text: string; done: number }[] }
export const incidentFull = (num: number) =>
  read((db) => {
    const i = db.query("SELECT * FROM incident WHERE num = ?").get(num) as (Omit<IncidentFull, "events" | "todos"> & { id: string }) | null
    if (!i) return undefined
    const events = db.query("SELECT ts,kind,actor,text,target FROM incident_event WHERE incident_id = ? ORDER BY ts, rowid").all(i.id) as IncidentFull["events"]
    const todos = db.query("SELECT text,done FROM todo WHERE incident_id = ? ORDER BY done, ts").all(i.id) as IncidentFull["todos"]
    return { ...i, events, todos } as IncidentFull
  }, undefined as IncidentFull | undefined)
export const openTodos = () => read((db) => db.query("SELECT t.text, i.num FROM todo t JOIN incident i ON i.id = t.incident_id WHERE t.done = 0 ORDER BY t.ts DESC LIMIT 50").all() as { text: string; num: number }[], [])
export const silverLessons = () => read((db) => db.query("SELECT title, body, source FROM knowledge WHERE tier = 'silver' ORDER BY ts DESC LIMIT 30").all() as { title: string; body: string; source: string }[], [])
