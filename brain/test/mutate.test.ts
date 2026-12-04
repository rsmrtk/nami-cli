import { expect, test } from "bun:test"
import { mutants, sample, TESTS } from "../script/mutate"
import { existsSync } from "node:fs"
import path from "node:path"

test("mutants change exactly one thing, skip comments and imports, and include a dropped regex alternative", () => {
  const source = ['import x from "y"', "// a comment with === inside", "const a = b === c && d > 2", "const re = /(?:foo|bar|baz)/", "return value"].join("\n")
  const all = mutants(source)
  expect(all.every((m) => m.line >= 3)).toBe(true)
  expect(all.some((m) => m.operator === "=== to !==" && m.mutated.includes("b !== c"))).toBe(true)
  expect(all.some((m) => m.operator === "&& to ||")).toBe(true)
  expect(all.some((m) => m.operator === "regex alternative dropped" && m.mutated.includes("(?:bar|baz)"))).toBe(true)
  for (const m of all) expect(m.source.split("\n").filter((l, i) => l !== source.split("\n")[i])).toHaveLength(1)
})

test("a cap takes an even sample, and every registered guard has an existing file and existing tests", () => {
  expect(sample([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5)).toEqual([1, 3, 5, 7, 9])
  expect(sample([1, 2], 5)).toEqual([1, 2])
  const brain = path.resolve(import.meta.dir, "..")
  for (const [file, tests] of Object.entries(TESTS)) {
    expect(existsSync(path.join(brain, file)), file).toBe(true)
    for (const t of tests) expect(existsSync(path.join(brain, t)), t).toBe(true)
  }
})
