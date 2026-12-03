import { expect, test } from "bun:test"
import { reservationReport, savingsPlansCoverageReport, utilizationReport } from "../tool/commitment-coverage"
import { forecast, render, type PriceFn } from "../tool/_shared/plan-cost"

const day = (covered: string, onDemand: string) => ({ Coverage: { SpendCoveredBySavingsPlans: covered, OnDemandCost: onDemand } })

test("Savings Plans coverage is the share of all the days' spend, not the first day's", () => {
  // day 1 is fully on-demand (0% covered), the next nine are 100% covered: the window is 90%, not 0%
  const entries = [day("0", "100"), ...Array.from({ length: 9 }, () => day("100", "0"))]
  const report = savingsPlansCoverageReport(entries)
  expect(report).toContain("90.0%")
  expect(report).toContain("$100.00 of $1,000.00")
  expect(report).toContain("10 day(s)")
})

test("no Savings Plans data is said to be missing, not shown as zero coverage", () => {
  expect(savingsPlansCoverageReport([])).toContain("no coverage data")
  expect(savingsPlansCoverageReport([{ Coverage: {} }])).toContain("no spend figures")
})

test("zero utilization of a real commitment is the worst case, and is not called 'no commitments'", () => {
  const wasted = utilizationReport({ Total: { Utilization: { TotalCommitment: "500", UtilizationPercentage: "0", UnusedCommitment: "500" } } })
  expect(wasted).toContain("0.0%")
  expect(wasted).toContain("unused commitment: $500.00")
  expect(wasted).not.toContain("no active commitments")
  expect(utilizationReport({ Total: { Utilization: { TotalCommitment: "0", UtilizationPercentage: "0" } } })).toContain("no active commitments")
  expect(utilizationReport({})).toContain("no active commitments")
})

test("a missing reservation figure stays missing", () => {
  expect(reservationReport({})).toContain("no coverage data")
  expect(reservationReport({ Total: { CoverageHours: { CoverageHoursPercentage: "62.5", OnDemandHours: "1200" } } })).toContain("62.5%")
})

const res = (type: string, values: Record<string, unknown>, name = "x") => ({ address: `${type}.${name}`, mode: "managed", type, values })
const planOf = (...resources: any[]) => ({ planned_values: { root_module: { resources } } })

test("identical price lookups are made once, however many resources ask", async () => {
  let calls = 0
  const price: PriceFn = async () => (calls++, 0.1)
  const nodes = Array.from({ length: 30 }, (_, i) => res("aws_instance", { instance_type: "c7i.large" }, `n${i}`))
  const f = await forecast(planOf(...nodes), "eu-north-1", price)
  expect(f.lines).toHaveLength(30)
  expect(calls).toBe(1 + 0) // one instance price; the 30 instances have no disks in the plan, so no storage lookup
})

test("disks written inside an instance are priced, and a root disk the plan does not show is said to be missing", async () => {
  const price: PriceFn = async (q) => (q.unit === "GB-Mo" ? 0.1 : 0.2)
  const withDisks = await forecast(planOf(res("aws_instance", { instance_type: "m5.large", root_block_device: [{ volume_size: 50, volume_type: "gp3" }], ebs_block_device: [{ volume_size: 200, volume_type: "gp3" }] })), "eu-north-1", price)
  expect(withDisks.lines.map((l) => l.monthly)).toEqual([146, 5, 20]) // 0.2 x 730, 50 x 0.1, 200 x 0.1
  const bare = await forecast(planOf(res("aws_instance", { instance_type: "m5.large" })), "eu-north-1", price)
  expect(bare.usageDriven.join(" ")).toContain("root disk size is not in the plan")
})

test("dedicated tenancy is not priced at the shared rate, and provisioned IOPS are listed as not included", async () => {
  const price: PriceFn = async () => 0.1
  const f = await forecast(planOf(res("aws_instance", { instance_type: "m5.large", tenancy: "dedicated" }), res("aws_ebs_volume", { size: 100, type: "io2", iops: 8000 }, "v")), "eu-north-1", price)
  expect(f.unpriced.join(" ")).toContain("dedicated tenancy")
  expect(f.usageDriven.join(" ")).toContain("8000 IOPS")
  expect(render(f)).toContain("Linux and shared tenancy assumed")
})
