import { expect, test } from "bun:test"
import { evaluate, run, show } from "../tool/_shared/calc"

test("arithmetic has the right precedence and names carry over", () => {
  expect(evaluate("2 + 3 * 4")).toBe(14)
  expect(evaluate("(2 + 3) * 4")).toBe(20)
  expect(evaluate("2 ^ 3 ^ 2")).toBe(512)
  expect(evaluate("-2 ^ 2")).toBe(-4)
  expect(evaluate("1_000 * 2.5e1")).toBe(25000)
  expect(evaluate("ceil(150*1800/9000/0.8)")).toBe(38)
  const out = run(["gpus = 14", "month = gpus*730*1.7662", "month + 1"])
  expect(show(out[1]!.value!)).toBe("18050.564")
  expect(out[2]!.value).toBeCloseTo(18051.564, 3)
})

test("what cannot be computed is reported, not guessed, and later lines still run", () => {
  const out = run(["1/0", "nope + 1", "2 +", "3 $ 4", "ok = 6*7"])
  expect(out.map((r) => !!r.error)).toEqual([true, true, true, true, false])
  expect(out[4]!.value).toBe(42)
  expect(() => evaluate("process.exit(1)")).toThrow()
})
