import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

const lock = readFileSync(path.join(import.meta.dir, "../skills.lock"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("|").map((x) => x.trim()))
// third-party skills are pinned in the lock; our own playbooks live in brain/skills and are reviewed with the code
const own = readdirSync(path.join(import.meta.dir, "../skills"))
const names = new Set([...lock.map((r) => r[0]), ...own])

test("every skill in the lock is pinned to a full commit and has a licence", () => {
  for (const [name, repo, sha, , licence] of lock) {
    expect(sha, name).toMatch(/^[0-9a-f]{40}$/)
    expect(repo, name).toMatch(/^[\w.-]+\/[\w.-]+$/)
    expect(licence, name).not.toBe("")
  }
})

test("an agent may only name skills that exist (pinned third-party or our own), and a specialist keeps the list to twelve (every name is paid for on every request)", () => {
  const dir = path.join(import.meta.dir, "../agent")
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const head = readFileSync(path.join(dir, f), "utf8").split("\n---\n")[0]!
    const block = /permission:\n {2}skill:\n((?: {4}.+\n?)+)/.exec(head)?.[1] ?? ""
    const allowed = [...block.matchAll(/^ {4}([\w-]+): allow/gm)].map((m) => m[1]!)
    for (const n of allowed) expect(names.has(n), `${f}: ${n}`).toBe(true)
    expect(allowed.length, f).toBeLessThanOrEqual(12)
  }
})

test("every playbook of ours has the frontmatter the skill loader needs, and every agent has the tool it is told to use", () => {
  for (const d of readdirSync(path.join(import.meta.dir, "../skills"))) {
    const text = readFileSync(path.join(import.meta.dir, "../skills", d, "SKILL.md"), "utf8")
    expect(text, d).toMatch(new RegExp(`^---\\nname: ${d}\\ndescription: .{20,}\\n---`))
  }
  for (const f of ["SRE", "finops", "MLOps", "DevOps", "Cloud God"]) {
    const text = readFileSync(path.join(import.meta.dir, "../agent", f + ".md"), "utf8")
    expect(text, f).toMatch(/^mode: all$/m)
    expect(text, f).toContain("`knowledge`")
  }
})
