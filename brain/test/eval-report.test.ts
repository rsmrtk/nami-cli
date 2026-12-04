import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { load, render, summarise, type Row } from "../evals/report"

const row = (over: Partial<Row> = {}): Row => ({ at: "2026-12-04T10:00:00Z", scenario: "s1", model: "m", variant: "high", pass: true, seconds: 100, calls: 20, usage: { steps: 10, input: 1000, output: 400, reasoning: 600, cost: 0.1 }, ...over })

test("runs are grouped by model and reasoning level, with the pass rate, time, calls, thinking share and cost per run", () => {
  const groups = summarise([row(), row({ pass: false, seconds: 200, scenario: "s2" }), row({ variant: "low", seconds: 50, usage: { steps: 5, input: 500, output: 300, reasoning: 100, cost: 0 } })])
  const high = groups.find((g) => g.key === "m · high")!
  expect(high.runs).toBe(2)
  expect(Math.round((100 * high.passed) / high.runs)).toBe(50)
  expect(high.seconds / high.runs).toBe(150)
  expect([...high.failing]).toEqual([["s2", 1]])
  const text = render(groups)
  expect(text).toContain("m · high")
  expect(text).toContain("50%")
  expect(text).toContain("failing: s2 (1)")
  expect(text).toContain("m · low")
})

test("the report reads the files the runner writes, skips damaged lines and can start from a date", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "results-"))
  writeFileSync(path.join(dir, "2026-12-03.jsonl"), JSON.stringify(row({ at: "2026-12-03T09:00:00Z" })) + "\nnot json\n")
  writeFileSync(path.join(dir, "2026-12-04.jsonl"), JSON.stringify(row()) + "\n\n" + JSON.stringify(row({ scenario: "s3" })) + "\n")
  expect(load(dir)).toHaveLength(3)
  expect(load(dir, "2026-12-04")).toHaveLength(2)
  expect(render(summarise([]))).toContain("No recorded runs yet")
})
