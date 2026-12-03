import { expect, test } from "bun:test"
import { lookbackDays, money } from "../tool/_shared/cloud"
import { totalsByKey } from "../tool/cost-diagnose"
import { stoppedInstancesReport, unattachedVolumesReport, volumeIdsOf } from "../tool/find-idle-resources"

const prices = { gp3_gb_month: 0.1, eip_month: 3.6, alb_month: 16.2 }

test("the cost of a long list counts everything found, not only the lines that are printed", () => {
  const volumes = Array.from({ length: 50 }, (_, i) => ({ VolumeId: `vol-${i}`, Size: 100, VolumeType: "gp3", CreateTime: "2026-01-01T00:00:00Z" }))
  const report = unattachedVolumesReport(volumes, prices)
  expect(report.cost).toBeCloseTo(500, 5) // 50 x 100 GiB x 0.10, not 20 x 100 x 0.10 = 200
  expect(report.body).toContain("and 30 more (counted in the total)")
})

test("volumes that are not gp3 are said to be priced at the gp3 rate", () => {
  const report = unattachedVolumesReport([{ VolumeId: "v", Size: 10, VolumeType: "io2" }], prices)
  expect(report.notes?.join(" ")).toContain("priced at the gp3 rate")
})

test("a stopped instance's disks are priced by their real size, and unread disks are said to be missing, never guessed", () => {
  const instances = [{ InstanceId: "i-1", InstanceType: "m5.large", BlockDeviceMappings: [{ Ebs: { VolumeId: "vol-a" } }, { Ebs: { VolumeId: "vol-b" } }] }]
  expect(volumeIdsOf(instances)).toEqual(["vol-a", "vol-b"])
  const sizes = new Map([["vol-a", 8], ["vol-b", 500]])
  const full = stoppedInstancesReport(instances, sizes, 0, prices)
  expect(full.cost).toBeCloseTo(50.8, 5) // 508 GiB, not "2 volumes x 30 GiB"
  const partial = stoppedInstancesReport(instances, new Map([["vol-a", 8]]), 1, prices)
  expect(partial.cost).toBeCloseTo(0.8, 5)
  expect(partial.notes?.join(" ")).toContain("could not be read, so they are NOT in the cost")
})

test("every page of Cost Explorer is added up", () => {
  const page = (service: string, amount: string) => ({ ResultsByTime: [{ Groups: [{ Keys: [service], Metrics: { UnblendedCost: { Amount: amount } } }] }] })
  expect(totalsByKey([page("EC2", "10.5"), page("EC2", "4.5"), page("S3", "1")])).toEqual({ EC2: 15, S3: 1 })
})

test("a look-back window must be a whole number of days, and a negative amount keeps its sign in front of the dollar", () => {
  expect(lookbackDays(undefined)).toEqual({ days: 30 })
  expect(lookbackDays(7)).toEqual({ days: 7 })
  for (const bad of [0, -5, 2.5, 9999, Number.NaN]) expect("error" in lookbackDays(bad)).toBe(true)
  expect(money(-12.5)).toBe("-$12.50")
  expect(money(1234.5)).toBe("$1,234.50")
})
