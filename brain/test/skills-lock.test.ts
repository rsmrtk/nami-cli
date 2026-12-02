import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"

const lock = readFileSync(path.join(import.meta.dir, "../skills.lock"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("|").map((x) => x.trim()))
const names = new Set(lock.map((r) => r[0]))

test("every skill in the lock is pinned to a full commit and has a licence", () => {
  for (const [name, repo, sha, , licence] of lock) {
    expect(sha, name).toMatch(/^[0-9a-f]{40}$/)
    expect(repo, name).toMatch(/^[\w.-]+\/[\w.-]+$/)
    expect(licence, name).not.toBe("")
  }
})

test("an agent may only name skills that exist in the lock, and keeps the list short (every name is paid for on every request)", () => {
  const dir = path.join(import.meta.dir, "../agent")
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const head = readFileSync(path.join(dir, f), "utf8").split("\n---\n")[0]!
    const block = /permission:\n {2}skill:\n((?: {4}.+\n?)+)/.exec(head)?.[1] ?? ""
    const allowed = [...block.matchAll(/^ {4}([\w-]+): allow/gm)].map((m) => m[1]!)
    for (const n of allowed) expect(names.has(n), `${f}: ${n}`).toBe(true)
    expect(allowed.length, f).toBeLessThanOrEqual(6)
  }
})
