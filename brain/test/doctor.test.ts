import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { diagnose, type Probe } from "../script/doctor"

function install(guards: string[], link: boolean) {
  const root = mkdtempSync(path.join(tmpdir(), "doctor-"))
  const brain = path.join(root, "brain-plugin")
  mkdirSync(brain)
  for (const g of guards) writeFileSync(path.join(brain, `${g}.ts`), "export {}")
  const dir = path.join(root, "plugin")
  if (link) symlinkSync(brain, dir)
  else {
    mkdirSync(dir)
    for (const g of guards) writeFileSync(path.join(dir, `${g}.ts`), "export {}")
  }
  return { dir, brain }
}
const ALL = ["policy-guard", "auto-guard", "context-guard", "undo-guard", "delegation-guard", "language-guard", "number-guard", "summary-guard", "output-guard", "eval-guard", "intent-guard", "self-guard", "plan-guard", "outcome-guard", "private-guard"]
const probe = (over: Partial<Probe> = {}, guards = ALL, link = true): Probe => {
  const { dir, brain } = install(guards, link)
  return { pluginDir: dir, brainPluginDir: brain, currentContext: () => "prod-sim", protectedPatterns: () => [/prod/i], config: () => ({ small_model: "ollama/x" }), memory: () => ({ incidents: 3, unconfirmed: 1, lessons: 2 }), reachable: async () => true, embeddings: () => ({ url: "http://localhost:11434/v1", local: true }), env: {}, ...over }
}
const levels = (checks: { level: string; what: string }[]) => Object.fromEntries(checks.map((c) => [c.what.slice(0, 18), c.level]))

test("a healthy install has no failure and no warning except the two it cannot know", async () => {
  const checks = await diagnose(probe({ config: () => ({ small_model: "x", prometheus_url: "http://p", loki_url: "http://l" }) }))
  expect(checks.filter((c) => c.level !== "ok")).toEqual([])
  expect(checks.some((c) => c.what.includes("looks like production"))).toBe(true)
})

test("a missing guard is a failure that names it, a copied plugin directory is a warning", async () => {
  const missing = await diagnose(probe({}, ALL.filter((g) => g !== "undo-guard")))
  expect(missing.find((c) => c.level === "FAIL")?.what).toContain("undo-guard")
  const copied = await diagnose(probe({}, ALL, false))
  expect(copied.some((c) => c.level === "warn" && c.what.includes("not a link"))).toBe(true)
  expect(copied.some((c) => c.level === "FAIL")).toBe(false)
})

test("the switches that turn a guard off are named, the memory backlog and unreachable observability are warned about", async () => {
  const checks = await diagnose(probe({ env: { NAMI_ALLOW_IMPLICIT_CONTEXT: "1", NAMI_UNDO_WITHOUT_LOOKING: "1", NAMI_FORCE_DELEGATION: "0" }, memory: () => ({ incidents: 19, unconfirmed: 17, lessons: 37 }), config: () => ({ prometheus_url: "http://p" }), reachable: async () => false }))
  const text = checks.filter((c) => c.level === "warn").map((c) => c.what).join("\n")
  expect(text).toContain("NAMI_ALLOW_IMPLICIT_CONTEXT=1")
  expect(text).toContain("NAMI_UNDO_WITHOUT_LOOKING=1")
  expect(text).toContain("NAMI_FORCE_DELEGATION=0")
  expect(text).toContain("17 of 19 incidents and 37 lessons wait")
  expect(text).toContain("does not answer")
  expect(text).toContain("Loki is not configured")
  expect(levels(checks)).toBeDefined()
})

test("no protected pattern means the context guard is reported as off", async () => {
  expect((await diagnose(probe({ protectedPatterns: () => [] }))).some((c) => c.level === "warn" && c.what.includes("context guard is switched off"))).toBe(true)
})

test("the embedding line: not configured is a warning, local is ok, remote is ok but named, remote under private mode is a warning", async () => {
  const text = async (over: Partial<Probe>) => (await diagnose(probe(over))).filter((c) => /embedding|private mode/.test(c.what))
  expect((await text({ embeddings: () => ({}) }))[0]).toMatchObject({ level: "warn" })
  expect((await text({ embeddings: () => ({}) }))[0]!.what).toContain("words only")
  expect((await text({}))[0]).toMatchObject({ level: "ok" })
  const remote = await text({ embeddings: () => ({ url: "https://dashscope.aliyuncs.com/v1", local: false }) })
  expect(remote[0]).toMatchObject({ level: "ok" })
  expect(remote[0]!.what).toContain("text of notes is sent there")
  const strict = await text({ embeddings: () => ({ url: "https://dashscope.aliyuncs.com/v1", local: false }), env: { NAMI_PRIVATE_MODE: "1" } })
  expect(strict[0]).toMatchObject({ level: "warn" })
  expect(strict.some((c) => c.what.includes("private mode is on"))).toBe(true)
})
