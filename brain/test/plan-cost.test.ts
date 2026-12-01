import { describe, expect, test } from "bun:test"
import { detectRegion, forecast, plannedResources, render, type PriceFn } from "../tool/_shared/plan-cost"

// Prices are injected, so none of this touches AWS. Numbers are the real
// eu-north-1 list prices from the Price List API on 2026-12-01.
const PRICES: Record<string, number> = {
  "EKS control plane": 0.1, "EC2 c7i-flex.large": 0.09077, "NAT gateway hour": 0.0460, "NAT gateway data": 0.046,
  "network LB hour": 0.0252, "EBS gp3": 0.0952, "public IPv4": 0.005,
}
const price: PriceFn = async (q) => PRICES[q.label]

const res = (type: string, values: Record<string, unknown>, name = "x") => ({ address: `${type}.${name}`, mode: "managed", type, values })
const planOf = (...resources: any[]) => ({ planned_values: { root_module: { resources, child_modules: [{ resources: [], child_modules: [] }] } } })

describe("forecasting a plan", () => {
  test("EKS control plane and node group add up the way the bill does", async () => {
    const f = await forecast(planOf(res("aws_eks_cluster", {}), res("aws_eks_node_group", { instance_types: ["c7i-flex.large"], scaling_config: [{ desired_size: 2 }] })), "eu-north-1", price)
    expect(f.lines.map((l) => l.monthly)).toEqual([73, 132.52])
    expect(f.total).toBe(205.52)
  })

  test("a NAT gateway is priced by the hour and its data charge is reported as unknown, not guessed", async () => {
    const f = await forecast(planOf(res("aws_nat_gateway", {})), "eu-north-1", price)
    expect(f.total).toBe(33.58)
    expect(f.usageDriven.join(" ")).toContain("NAT data processing")
  })

  test("NAT data is only priced when the caller supplies the traffic", async () => {
    const f = await forecast(planOf(res("aws_nat_gateway", {})), "eu-north-1", price, { natGbPerMonth: 100 })
    expect(f.total).toBe(38.18)
    expect(f.usageDriven).toEqual([])
  })

  test("load balancers are priced by kind and flag the usage-based part", async () => {
    const f = await forecast(planOf(res("aws_lb", { load_balancer_type: "network" })), "eu-north-1", price)
    expect(f.total).toBe(18.4)
    expect(f.usageDriven[0]).toContain("NLCU")
  })

  test("a value unknown at plan time goes to unpriced instead of being assumed", async () => {
    const f = await forecast(planOf(res("aws_instance", {}), res("aws_ebs_volume", {})), "eu-north-1", price)
    expect(f.total).toBe(0)
    expect(f.unpriced).toHaveLength(2)
  })

  test("a resource type it cannot price is listed, so the total reads as a floor", async () => {
    const f = await forecast(planOf(res("aws_db_instance", { instance_class: "db.m6g.large" }), res("aws_security_group", {})), "eu-north-1", price)
    expect(f.unpriced).toEqual(["aws_db_instance"])
    expect(render(f)).toContain("the total is a floor")
  })

  test("a failed price lookup is unpriced, never zero", async () => {
    const f = await forecast(planOf(res("aws_eks_cluster", {})), "eu-north-1", async () => undefined)
    expect(f.lines).toEqual([])
    expect(f.unpriced[0]).toContain("EKS control plane")
  })

  test("data sources are not resources", () => {
    const plan = { planned_values: { root_module: { resources: [{ address: "d", mode: "data", type: "aws_iam_policy_document", values: {} }] } } }
    expect(plannedResources(plan)).toEqual([])
  })

  test("child modules are walked at any depth", () => {
    const plan = { planned_values: { root_module: { child_modules: [{ child_modules: [{ resources: [res("aws_eip", {})] }] }] } } }
    expect(plannedResources(plan)).toHaveLength(1)
  })

  test("the region is read from the plan, with the provider block first", () => {
    expect(detectRegion({ variables: { region: { value: "eu-north-1" } } })).toBe("eu-north-1")
    expect(detectRegion({ planned_values: { root_module: { resources: [res("aws_eip", { region: "eu-west-1" })] } } })).toBe("eu-west-1")
    expect(detectRegion({ variables: { region: { value: "mars-1" } } })).toBeUndefined()
  })
})
