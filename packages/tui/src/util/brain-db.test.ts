import { describe, expect, test } from "bun:test"
import { contextProtection } from "./brain-db"

test("a production-looking context is guarded, a lab one says nothing, and the switches are honoured", () => {
  const saved = { p: process.env.NAMI_PROTECTED_CONTEXTS, a: process.env.NAMI_ALLOW_IMPLICIT_CONTEXT }
  try {
    delete process.env.NAMI_PROTECTED_CONTEXTS
    delete process.env.NAMI_ALLOW_IMPLICIT_CONTEXT
    expect(contextProtection("kind-hm-demo")).toBeUndefined()
    expect(contextProtection("")).toBeUndefined()
    expect(["guarded", "open"]).toContain(contextProtection("prod-sim")!) // which one depends on whether this machine has the guard installed
    process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = "1"
    expect(contextProtection("prod-sim")).toBe("open")
    delete process.env.NAMI_ALLOW_IMPLICIT_CONTEXT
    process.env.NAMI_PROTECTED_CONTEXTS = "^staging"
    expect(contextProtection("prod-sim")).toBeUndefined()
    expect(["guarded", "open"]).toContain(contextProtection("staging-1")!)
  } finally {
    for (const [key, value] of [["NAMI_PROTECTED_CONTEXTS", saved.p], ["NAMI_ALLOW_IMPLICIT_CONTEXT", saved.a]] as const) value === undefined ? delete process.env[key] : (process.env[key] = value)
  }
})

test("finding stats: none before the table exists, and counts by status and agent in the window", async () => {
  const { Database } = await import("bun:sqlite")
  const { mkdtempSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const path = await import("node:path")
  const { findingStats } = await import("./brain-db")
  const dir = mkdtempSync(path.join(tmpdir(), "fs-"))
  const file = path.join(dir, "incidents.db")
  const saved = process.env.HM_INCIDENTS_DB
  process.env.HM_INCIDENTS_DB = file
  try {
    expect(findingStats().total).toBe(0) // no file
    const db = new Database(file)
    db.exec("CREATE TABLE meta (key TEXT, value TEXT)")
    db.close()
    expect(findingStats().total).toBe(0) // a file without the table
    const w = new Database(file)
    w.exec("CREATE TABLE finding (id TEXT, ts TEXT, agent TEXT, status TEXT, evidence TEXT)")
    const now = Date.parse("2026-12-04T12:00:00Z")
    const ins = w.query("INSERT INTO finding VALUES (?,?,?,?,?)")
    ins.run("1", "2026-12-04T11:30:00Z", "SRE", "observed", '[{"type":"command","ref":"x"}]')
    ins.run("2", "2026-12-04T11:40:00Z", "DevOps", "inferred", '[{"type":"finding","ref":"1"}]')
    ins.run("3", "2026-12-04T11:50:00Z", "DevOps", "inferred", "[]")
    ins.run("4", "2026-12-04T11:50:00Z", "SRE", "rejected", "[]") // closed: not counted
    ins.run("5", "2026-12-04T05:00:00Z", "SRE", "observed", "[]") // outside the window
    w.close()
    expect(findingStats(180, now)).toEqual({ total: 3, observed: 1, inferred: 2, agents: 2, withoutEvidence: 1 })
  } finally {
    saved === undefined ? delete process.env.HM_INCIDENTS_DB : (process.env.HM_INCIDENTS_DB = saved)
  }
})

describe("change plans in the sidebar", () => {
  test("pending and still-valid approved plans are counted; expired, rejected and strangers' files are not", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const path = await import("node:path")
    const { planStats } = await import("./brain-db")
    const dir = mkdtempSync(path.join(tmpdir(), "planstats-"))
    expect(planStats(dir)).toEqual({ pending: 0, approved: 0 }) // no directory is not an error
    const plans = path.join(dir, ".naki", "plans")
    mkdirSync(plans, { recursive: true })
    const now = Date.parse("2026-12-05T12:00:00Z")
    const put = (name: string, body: object | string) => writeFileSync(path.join(plans, name), typeof body === "string" ? body : JSON.stringify(body))
    put("plan-00000001.json", { status: "pending" })
    put("plan-00000002.json", { status: "approved", expires_at: "2026-12-05T13:00:00Z" })
    put("plan-00000003.json", { status: "approved", expires_at: "2026-12-05T11:00:00Z" })
    put("plan-00000004.json", { status: "rejected" })
    put("plan-00000005.json", "{not json")
    put("notes.json", { status: "pending" })
    expect(planStats(dir, now)).toEqual({ pending: 1, approved: 1 })
  })
})
