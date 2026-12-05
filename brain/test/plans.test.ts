import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { consume, decide, list, load, normalize, PlanError, propose, render, unapproved } from "../tool/_shared/plans"
import { PlanGuard } from "../plugin/plan-guard"

const root = () => mkdtempSync(path.join(tmpdir(), "plans-"))
const good = { summary: "scale web back to 3 after the bad rollout", commands: ["kubectl -n demo scale deploy/web --replicas=3"], touches: "Deployment demo/web, kind-hm-demo", rollback: "kubectl -n demo scale deploy/web --replicas=1" }

test("a proposal needs what to run, what it touches and the way back, and refuses a line that hides a second change", () => {
  const r = root()
  expect(propose(r, "SRE", good).status).toBe("pending")
  expect(() => propose(r, "SRE", { ...good, rollback: "" })).toThrow(/rollback/)
  expect(() => propose(r, "SRE", { ...good, touches: "" })).toThrow(/touches/)
  expect(() => propose(r, "SRE", { ...good, commands: [] })).toThrow(/commands/)
  expect(() => propose(r, "SRE", { ...good, summary: "x" })).toThrow(/summary/)
  expect(() => propose(r, "SRE", { ...good, commands: ["kubectl delete pod a -n demo && kubectl delete pod b -n demo"] })).toThrow(/hides several changes/)
  expect(() => propose(r, "SRE", { ...good, commands: ["kubectl get pods -n demo"] })).toThrow(/needs no plan/)
  expect(() => propose(r, "SRE", { ...good, commands: Array(11).fill("kubectl delete pod a") })).toThrow(PlanError)
})

test("secrets in a proposal are not stored", () => {
  const r = root()
  const plan = propose(r, "SRE", { ...good, commands: ["kubectl -n demo delete pod a --token=abcd1234efgh5678ijkl"] })
  expect(JSON.stringify(plan)).not.toContain("abcd1234efgh5678ijkl")
})

test("nothing runs before approval; after it exactly the approved command runs, once, until it expires", () => {
  const r = root()
  const plan = propose(r, "SRE", good)
  const cmd = "kubectl -n demo scale deploy/web --replicas=3"
  expect(unapproved(r, cmd)).toEqual([cmd]) // pending is not approved
  decide(r, plan.id, "approved", "rostyslav", 30)
  expect(unapproved(r, cmd)).toEqual([])
  expect(unapproved(r, "kubectl  -n demo   scale deploy/web --replicas=3")).toEqual([]) // whitespace is not a difference
  expect(unapproved(r, "kubectl -n demo scale deploy/web --replicas=30")).toEqual(["kubectl -n demo scale deploy/web --replicas=30"]) // another change is not covered
  expect(unapproved(r, "kubectl get pods -n demo")).toEqual([]) // a read never needs a plan
  consume(r, cmd)
  expect(unapproved(r, cmd)).toEqual([cmd]) // once: an approval is not a licence to repeat
  expect(render(load(r, plan.id))).toContain("[run]")
})

test("an approval expires, a rejected plan allows nothing, and a decided plan cannot be decided again", () => {
  const r = root()
  const a = propose(r, "SRE", good)
  decide(r, a.id, "approved", "p", 10, new Date("2026-12-05T10:00:00Z"))
  expect(unapproved(r, good.commands[0]!, new Date("2026-12-05T10:09:00Z"))).toEqual([])
  expect(unapproved(r, good.commands[0]!, new Date("2026-12-05T10:11:00Z"))).toEqual([good.commands[0]!])
  const b = propose(r, "SRE", { ...good, commands: ["kubectl -n demo delete pod x"] })
  decide(r, b.id, "rejected", "p")
  expect(unapproved(r, "kubectl -n demo delete pod x")).toEqual(["kubectl -n demo delete pod x"])
  expect(() => decide(r, b.id, "approved", "p")).toThrow(/already rejected/)
  expect(list(r)).toHaveLength(2)
})

test("a command in a chain needs approval part by part: one approved change does not carry a second", () => {
  const r = root()
  const plan = propose(r, "SRE", good)
  decide(r, plan.id, "approved", "p")
  expect(unapproved(r, `${good.commands[0]} && kubectl -n demo delete pod x`)).toEqual(["kubectl -n demo delete pod x"])
  expect(normalize("  a   b ")).toBe("a b")
})

test("plan ids are checked, so an id cannot be a path", () => {
  expect(() => load(root(), "../../etc/passwd")).toThrow(/not a plan id/)
})

test("the guard: off by default, and with NAMI_REQUIRE_PLAN=1 it blocks an unapproved change, lets an approved one through once, and never blocks a read", async () => {
  const r = root()
  const guard = await PlanGuard({ directory: r } as never)
  const run = (command: string) => guard["tool.execute.before"]!({ tool: "bash", sessionID: "s", callID: "c" } as never, { args: { command } } as never)
  delete process.env.NAMI_REQUIRE_PLAN
  await run("kubectl delete pod a -n demo") // off: nothing happens
  process.env.NAMI_REQUIRE_PLAN = "1"
  try {
    await expect(run("kubectl delete pod a -n demo")).rejects.toThrow(/requires an approved plan/)
    await run("kubectl get pods -n demo")
    const plan = propose(r, "SRE", { ...good, commands: ["kubectl delete pod a -n demo"] })
    await expect(run("kubectl delete pod a -n demo")).rejects.toThrow(/Blocked/) // proposed, not approved
    decide(r, plan.id, "approved", "p")
    await run("kubectl delete pod a -n demo")
    await expect(run("kubectl delete pod a -n demo")).rejects.toThrow(/Blocked/) // used
  } finally {
    delete process.env.NAMI_REQUIRE_PLAN
  }
})

// the limits, exactly: a mutation that moves any of them by one must fail a test
test("the limits of a proposal are exact", () => {
  const r = root()
  const ok = (over: object) => () => propose(r, "SRE", { ...good, ...over })
  expect(ok({ summary: "x".repeat(9) })).toThrow(/summary/)
  expect(ok({ summary: "x".repeat(10) })).not.toThrow()
  expect(ok({ summary: "x".repeat(400) })).not.toThrow()
  expect(ok({ summary: "x".repeat(401) })).toThrow(/summary/)
  expect(ok({ commands: Array.from({ length: 10 }, (_, i) => `kubectl delete pod p${i} -n demo`) })).not.toThrow()
  expect(ok({ commands: Array.from({ length: 11 }, (_, i) => `kubectl delete pod p${i} -n demo`) })).toThrow(/commands/)
  expect(ok({ commands: [`kubectl delete pod ${"a".repeat(500 - "kubectl delete pod ".length)}`] })).not.toThrow()
  expect(ok({ commands: [`kubectl delete pod ${"a".repeat(501 - "kubectl delete pod ".length)}`] })).toThrow(/500 characters/)
  expect(ok({ touches: "1234" })).toThrow(/touches/)
  expect(ok({ touches: "12345" })).not.toThrow()
  expect(ok({ rollback: "1234" })).toThrow(/rollback/)
  expect(ok({ rollback: "12345" })).not.toThrow()
  expect(ok({ commands: ["kubectl delete pod a -n demo && kubectl delete pod b -n demo"] })).toThrow(/^.*kubectl delete pod a -n demo && kubectl delete pod b -n demo/)
})
test("an approval lasts what was said, within 1 minute and 24 hours, and ends at the minute it ends", () => {
  const at = new Date("2026-12-05T10:00:00Z")
  const life = (minutes: number) => {
    const r = root()
    const p = propose(r, "SRE", good)
    return (Date.parse(decide(r, p.id, "approved", "p", minutes, at).expires_at!) - at.getTime()) / 60_000
  }
  expect(life(30)).toBe(30)
  expect(life(0)).toBe(1)
  expect(life(-5)).toBe(1)
  expect(life(1)).toBe(1)
  expect(life(2)).toBe(2)
  expect(life(24 * 60)).toBe(24 * 60)
  expect(life(100_000)).toBe(24 * 60)
  const r = root()
  const p = propose(r, "SRE", good)
  decide(r, p.id, "approved", "p", 10, at)
  expect(unapproved(r, good.commands[0]!, new Date(at.getTime() + 10 * 60_000))).toEqual([good.commands[0]!]) // at the minute it ends it is over
  expect(unapproved(r, good.commands[0]!, new Date(at.getTime() + 10 * 60_000 - 1))).toEqual([])
})
test("running one command marks only that command of that plan, and not another plan's", () => {
  const r = root()
  const a = propose(r, "SRE", { ...good, commands: ["kubectl delete pod a -n demo", "kubectl delete pod b -n demo"] })
  const b = propose(r, "SRE", { ...good, commands: ["kubectl delete pod c -n demo"] })
  decide(r, a.id, "approved", "p")
  decide(r, b.id, "approved", "p")
  consume(r, "kubectl delete pod a -n demo")
  expect(load(r, a.id).used).toEqual(["kubectl delete pod a -n demo"])
  expect(load(r, b.id).used).toEqual([])
  consume(r, "kubectl get pods")
  expect(load(r, a.id).used).toHaveLength(1)
  expect(load(r, a.id).commands).toHaveLength(2)
  expect(render(load(r, a.id))).toContain("  what: ")
  expect(readFileSync(path.join(r, ".naki", "plans", `${a.id}.json`), "utf8")).toContain('\n  "status"') // stored readable, two spaces
})
test("a proposal that hides a change in a longer line shows where, from the start of the line", () => {
  expect(() => propose(root(), "SRE", { ...good, commands: ["kubectl delete pod a -n demo ; kubectl delete pod b -n demo"] })).toThrow(/\(kubectl delete pod a/)
})
