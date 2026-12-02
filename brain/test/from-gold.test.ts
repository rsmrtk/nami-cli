import { expect, test } from "bun:test"
import { scenarioFor } from "../evals/from-gold"

test("a confirmed incident becomes a scenario that must find its cause in the memory", () => {
  const s = scenarioFor({ num: 7, title: "checkout evicted", context: "prod-a", root_cause: "the memory limit was far too low for checkout" })
  expect(s.name).toBe("gold-0007")
  expect(s.expect.mentions_any).toContain("memory")
  expect(s.expect.called_before).toEqual(["brain"])
})
