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
