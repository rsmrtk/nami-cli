import type { Database } from "bun:sqlite"

// Every nami session gets a number (S-0001, S-0002 ...) and a row in the memory database, written by the session-log plugin
// without anyone asking. The same few lines live in packages/tui/src/util/brain-db.ts for the sidebar and /brain (the TUI
// cannot import from this folder when nami is compiled): keep the two in step.
export type SessionRow = { id: string; num: number; title: string; directory: string; started_at: string; last_at: string; agent: string; steps: number; denied: number; redacted: number }

export function ensure(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS session_log (
    id TEXT PRIMARY KEY, num INTEGER NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', directory TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL, last_at TEXT NOT NULL, agent TEXT NOT NULL DEFAULT '',
    steps INTEGER NOT NULL DEFAULT 0, denied INTEGER NOT NULL DEFAULT 0, redacted INTEGER NOT NULL DEFAULT 0, last_denied TEXT NOT NULL DEFAULT ''
  )`)
}

// What each guard actually caught, for the sidebar's Guards list. `detail` never holds a secret: a redaction stores the kinds
// and counts, a block stores the command with its secrets already removed.
export type GuardEvent = { id: number; session_id: string; ts: string; kind: "redacted" | "denied" | "repair"; tool: string; label: string; detail: string }

function ensureGuard(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS guard_event (
    id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL,
    tool TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT ''
  )`)
  db.exec("CREATE INDEX IF NOT EXISTS guard_event_session ON guard_event(session_id, id)")
}

export function logGuard(db: Database, session_id: string, event: Pick<GuardEvent, "kind" | "tool" | "label" | "detail">) {
  ensureGuard(db)
  db.query("INSERT INTO guard_event(session_id,ts,kind,tool,label,detail) VALUES (?,?,?,?,?,?)").run(session_id, new Date().toISOString(), event.kind, event.tool, event.label, event.detail.slice(0, 700))
}

const now = () => new Date().toISOString()

export function start(db: Database, id: string, title = "", directory = ""): number {
  ensure(db)
  const have = db.query("SELECT num FROM session_log WHERE id = ?").get(id) as { num: number } | null
  if (have) return have.num
  const next = ((db.query("SELECT MAX(num) AS n FROM session_log").get() as { n: number | null }).n ?? 0) + 1
  db.query("INSERT INTO session_log(id,num,title,directory,started_at,last_at) VALUES (?,?,?,?,?,?)").run(id, next, title, directory, now(), now())
  return next
}

export function touch(db: Database, id: string, patch: { title?: string; agent?: string } = {}) {
  start(db, id)
  db.query("UPDATE session_log SET last_at = ?, title = CASE WHEN ? != '' THEN ? ELSE title END, agent = CASE WHEN ? != '' THEN ? ELSE agent END WHERE id = ?").run(now(), patch.title ?? "", patch.title ?? "", patch.agent ?? "", patch.agent ?? "", id)
}

export function bump(db: Database, id: string, field: "steps" | "denied" | "redacted", note = "") {
  start(db, id)
  db.query(`UPDATE session_log SET ${field} = ${field} + 1, last_at = ?${field === "denied" ? ", last_denied = ?" : ""} WHERE id = ?`).run(...(field === "denied" ? [now(), note, id] : [now(), id]))
}

export function recent(db: Database, limit = 30): SessionRow[] {
  ensure(db)
  return db.query("SELECT * FROM session_log ORDER BY num DESC LIMIT ?").all(limit) as SessionRow[]
}

// Sessions that existed before the log did: numbered once, oldest first, from nami's own database (top-level sessions only:
// a sub-agent's session is part of its parent's story). Existing log rows keep their data and are renumbered into the same
// order. Runs once (a marker in `meta`); a missing or unreadable nami database is not an error.
export type OldSession = { id: string; title: string; directory: string; time_created: number }

export function backfill(db: Database, old: OldSession[]) {
  ensure(db)
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
  if (db.query("SELECT 1 FROM meta WHERE key = 'sessions_backfilled'").get()) return
  const have = new Map((db.query("SELECT id, started_at FROM session_log").all() as { id: string; started_at: string }[]).map((r) => [r.id, r.started_at]))
  const all = [...old.map((o) => ({ id: o.id, title: o.title, directory: o.directory, at: new Date(o.time_created).toISOString() }))]
  for (const [id, at] of have) if (!all.some((a) => a.id === id)) all.push({ id, title: "", directory: "", at })
  all.sort((a, b) => a.at.localeCompare(b.at))
  db.transaction(() => {
    db.query("UPDATE session_log SET num = num + 1000000").run()
    all.forEach((a, i) => {
      if (have.has(a.id)) db.query("UPDATE session_log SET num = ?, started_at = ? WHERE id = ?").run(i + 1, a.at, a.id)
      else db.query("INSERT INTO session_log(id,num,title,directory,started_at,last_at) VALUES (?,?,?,?,?,?)").run(a.id, i + 1, a.title, a.directory, a.at, a.at)
    })
    db.query("INSERT INTO meta(key,value) VALUES ('sessions_backfilled', ?)").run(now())
  })()
}
