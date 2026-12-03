import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

test("sessions are numbered and counted without anyone asking, and the TUI reads the same rows", async () => {
  process.env.NAMI_DB = "/nonexistent/nami.db" // never read the real session history in a test
  process.env.HM_INCIDENTS_DB = path.join(mkdtempSync(path.join(tmpdir(), "nami-")), "i.db")
  const { SessionLog } = await import("../plugin/session-log")
  const { OutputGuard } = await import("../plugin/output-guard")
  const log = await SessionLog({} as never)
  const guard = await OutputGuard({} as never)
  await log.event!({ event: { type: "session.created", properties: { info: { id: "ses_a", title: "first", directory: "/x" } } } as never })
  await log.event!({ event: { type: "session.created", properties: { info: { id: "ses_b", title: "second" } } } as never })
  await log.event!({ event: { type: "session.updated", properties: { info: { id: "ses_b", title: "second renamed" } } } as never })
  const input = { tool: "bash", sessionID: "ses_b", callID: "c", args: {} }
  await log["tool.execute.after"]!(input, { title: "", metadata: {}, output: "ok" })
  await guard["tool.execute.after"]!(input, { title: "", metadata: {}, output: "token=abcdef123456" })
  const { sessions, sessionId } = await import("../../packages/tui/src/util/brain-db")
  const rows = sessions()
  expect(rows.map((r) => sessionId(r.num))).toEqual(["S-0002", "S-0001"])
  expect(rows[0]).toMatchObject({ id: "ses_b", title: "second renamed", steps: 1, redacted: 1 })
  // the Guards list shows WHAT was caught: the kind of secret, never the secret
  const { guardEvents } = await import("../../packages/tui/src/util/brain-db")
  const caught = guardEvents("ses_b")
  expect(caught).toHaveLength(1)
  expect(caught[0]).toMatchObject({ kind: "redacted", tool: "bash", label: "password / token value" })
  expect(caught[0]!.detail).toMatch(/^password \/ token value ×1 ‹\d+ chars›$/)
  expect(JSON.stringify(caught)).not.toContain("abcdef123456")
  expect(guardEvents("ses_a")).toEqual([])
})

test("sessions from before the log are numbered once, oldest first, and the one already logged keeps its data", async () => {
  const { Database } = await import("bun:sqlite")
  const { backfill, ensure, start, touch, recent } = await import("../tool/_shared/sessions")
  const db = new Database(":memory:")
  ensure(db)
  start(db, "ses_now", "today", "/x") // logged before the backfill ran: would be S-0001
  touch(db, "ses_now", { agent: "SRE" })
  backfill(db, [
    { id: "ses_old2", title: "second", directory: "/", time_created: Date.parse("2026-11-02") },
    { id: "ses_old1", title: "first", directory: "/", time_created: Date.parse("2026-11-01") },
  ])
  const rows = recent(db).reverse()
  expect(rows.map((r) => [r.num, r.id])).toEqual([[1, "ses_old1"], [2, "ses_old2"], [3, "ses_now"]])
  expect(rows[2]).toMatchObject({ agent: "SRE", title: "today" })
  backfill(db, []) // second run changes nothing
  expect(recent(db).length).toBe(3)
  expect(start(db, "ses_next")).toBe(4)
})
