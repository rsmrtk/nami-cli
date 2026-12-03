import { expect, test } from "bun:test"
import { bestOption, renderRecommendations } from "../tool/rightsizing-check"
import { summarizeAllocation } from "../tool/k8s-cost-breakdown"

const rec = (name: string, finding: string, options: { type: string; save?: number }[]) => ({
  instanceName: name,
  currentInstanceType: "m5.2xlarge",
  finding,
  recommendationOptions: options.map((o) => ({ instanceType: o.type, savingsOpportunity: o.save === undefined ? undefined : { estimatedMonthlySavings: { value: o.save } } })),
})

test("the size shown is the size whose saving is quoted", () => {
  const r = rec("api", "OVER_PROVISIONED", [{ type: "m5.xlarge", save: 40 }, { type: "m5.large", save: 90 }])
  expect(bestOption(r)).toEqual({ type: "m5.large", saving: 90 })
  expect(renderRecommendations([r], "OVER_PROVISIONED")).toContain("m5.large")
  expect(renderRecommendations([r], "OVER_PROVISIONED")).not.toContain("m5.xlarge")
})

test("the finding is matched however the API spells it, and the total covers every instance, not only the twenty printed", () => {
  const many = Array.from({ length: 30 }, (_, i) => rec(`n${i}`, "Overprovisioned", [{ type: "m5.large", save: 10 }]))
  const out = renderRecommendations(many, "OVER_PROVISIONED")
  expect(out).toContain("30 instance(s)")
  expect(out).toContain("$300.00") // 30 x 10, not 20 x 10
  expect(out).toContain("and 10 more (counted in the total)")
})

test("an empty answer lists which findings did come back, and an under-provisioned one is never shown as a saving", () => {
  expect(renderRecommendations([rec("a", "OPTIMIZED", [])], "OVER_PROVISIONED")).toContain("the findings returned were: OPTIMIZED")
  const under = renderRecommendations([rec("a", "UNDER_PROVISIONED", [{ type: "m5.4xlarge" }])], "UNDER_PROVISIONED")
  expect(under).toContain("not a saving")
  expect(under).toContain("No saving is quoted")
})

test("an allocation shows GPU cost and calls idle and unallocated what they are", () => {
  const entry = (total: number, extra: Record<string, number> = {}) => ({ totalCost: total, cpuCost: 1, ramCost: 1, ...extra })
  const out = summarizeAllocation({ data: [{ ml: entry(1000, { gpuCost: 900 }), web: entry(100), __idle__: entry(400) }] }, "namespace")
  expect(out).toContain("gpu $900.00")
  expect(out).toContain("idle capacity (paid for, used by no workload)")
  expect(out).toContain("idle capacity is 26.7% of the total")
  expect(out).toContain("total: $1,500.00")
})

test("several daily windows are added up, not just the last one", () => {
  const day = { ml: { totalCost: 10, cpuCost: 10 } }
  const out = summarizeAllocation({ data: [day, day, day] }, "namespace")
  expect(out).toContain("total: $30.00")
  expect(out).toContain("3 windows added up")
})
