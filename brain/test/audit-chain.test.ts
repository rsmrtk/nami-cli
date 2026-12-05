import { expect, test } from "bun:test"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { audit, policyVersion, verifyAudit } from "../tool/_shared/audit"

const trail = async (n = 5) => {
  const root = mkdtempSync(path.join(tmpdir(), "audit-"))
  for (let i = 0; i < n; i++) await audit({ tool: "bash", command: `kubectl get pods -n demo # ${i}`, verdict: i === 3 ? "deny" : "allow", rule: i === 3 ? "no force" : undefined, policy: policyVersion("rules: []") }, root)
  return path.join(root, ".naki", "audit.jsonl")
}

test("an untouched trail verifies, and every line names the policy that decided it", async () => {
  const file = await trail()
  expect(verifyAudit(file)).toMatchObject({ ok: true, entries: 5, chained: 5 })
  expect(JSON.parse(readFileSync(file, "utf8").split("\n")[0]!).policy).toBe(policyVersion("rules: []"))
})

test("an edited line, a removed line, an inserted line and a reordering are each found, with the line number", async () => {
  const file = await trail()
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean)

  writeFileSync(file, lines.map((l, i) => (i === 3 ? l.replace('"deny"', '"allow"') : l)).join("\n") + "\n")
  expect(verifyAudit(file)).toMatchObject({ ok: false, brokenAt: 4, why: "the content of this line was changed" })

  writeFileSync(file, lines.filter((_, i) => i !== 2).join("\n") + "\n")
  expect(verifyAudit(file)).toMatchObject({ ok: false, brokenAt: 3 })

  writeFileSync(file, [lines[0]!, lines[2]!, lines[1]!, ...lines.slice(3)].join("\n") + "\n")
  expect(verifyAudit(file).ok).toBe(false)

  writeFileSync(file, [...lines.slice(0, 2), lines[0]!, ...lines.slice(2)].join("\n") + "\n")
  expect(verifyAudit(file).ok).toBe(false)
})

test("a trail written before the chain existed is accepted up to the first chained line, and not after it", async () => {
  const file = await trail(2)
  const old = JSON.stringify({ at: "2026-01-01T00:00:00Z", tool: "bash", command: "kubectl get pods", verdict: "allow" })
  const chained = readFileSync(file, "utf8")
  writeFileSync(file, old + "\n" + chained)
  expect(verifyAudit(file)).toMatchObject({ ok: true, entries: 3, chained: 2 }) // old lines first, then the chain
  writeFileSync(file, chained + old + "\n")
  expect(verifyAudit(file)).toMatchObject({ ok: false, why: "a line without a hash after the chain began" })
})

import { appendFileSync } from "node:fs"
test("the policy version is a short hash of the text, and 'none' when there is no policy", () => {
  expect(policyVersion(undefined)).toBe("none")
  expect(policyVersion("rules: []")).toMatch(/^[0-9a-f]{12}$/)
  expect(policyVersion("rules: []")).not.toBe(policyVersion("rules: [x]"))
  expect(policyVersion("")).not.toBe("none") // an empty policy file is a policy, a missing one is not
})
test("a long trail still chains (the last line is read from the tail), and an entry with no command is fine", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "audit-long-"))
  for (let i = 0; i < 30; i++) await audit({ tool: "bash", command: `echo ${"x".repeat(900)} ${i}`, verdict: "allow" }, root)
  await audit({ tool: "task", verdict: "allow" }, root)
  await audit({ tool: "bash", command: "kubectl get pods", verdict: "allow" }, root)
  const file = path.join(root, ".naki", "audit.jsonl")
  expect(readFileSync(file).length).toBeGreaterThan(8192 * 3)
  expect(verifyAudit(file)).toMatchObject({ ok: true, entries: 32, chained: 32 })
})
test("the line number of a break is exact, and an unparseable line is a break", async () => {
  const file = await trail(4)
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean)
  writeFileSync(file, [lines[0]!, "{not json", ...lines.slice(2)].join("\n") + "\n")
  expect(verifyAudit(file)).toMatchObject({ ok: false, brokenAt: 2, why: "a line is not JSON" })
  const f2 = await trail(3)
  appendFileSync(f2, JSON.stringify({ tool: "bash", verdict: "allow" }) + "\n")
  expect(verifyAudit(f2)).toMatchObject({ ok: false, brokenAt: 4, why: "a line without a hash after the chain began" })
})
