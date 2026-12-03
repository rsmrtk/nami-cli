// Prices what a Terraform plan will bill per month, before anything is applied.
// Pure functions: the plan goes in, a list of priced lines comes out. Prices
// are looked up through an injected function so the maths is testable offline;
// the tool wires it to the AWS Price List API.
//
// What it will NOT do is guess: a resource type it cannot price is listed as
// unpriced, and usage-driven charges (NAT data, LCUs, cross-AZ traffic) are
// reported as unknown unless the caller supplies the usage.

export const HOURS_PER_MONTH = 730

export type PriceQuery = {
  service: "AmazonEC2" | "AmazonEKS" | "AmazonVPC"
  region: string
  // TERM_MATCH filters, besides location which is added from the region.
  filters: Record<string, string>
  // The unit the price must be quoted in, so "Hrs" is never read as "GB-Mo".
  unit: string
  label: string
}

export type PriceFn = (query: PriceQuery) => Promise<number | undefined>

export type Line = { item: string; quantity: string; unit: string; monthly: number; source: string }
export type Forecast = { region: string; lines: Line[]; unpriced: string[]; usageDriven: string[]; total: number }

type Resource = { address: string; type: string; values: Record<string, any> }

// Walks root + child modules; a plan nests modules arbitrarily deep.
export function plannedResources(plan: any): Resource[] {
  const found: Resource[] = []
  const walk = (module: any) => {
    for (const r of module?.resources ?? []) if (r.mode !== "data") found.push({ address: r.address, type: r.type, values: r.values ?? {} })
    for (const child of module?.child_modules ?? []) walk(child)
  }
  walk(plan?.planned_values?.root_module)
  return found
}

// EC2 and VPC usage types carry a region prefix ("EUN1-"); us-east-1 has none.
const USAGE_PREFIX: Record<string, string> = {
  "us-east-1": "", "us-east-2": "USE2-", "us-west-1": "USW1-", "us-west-2": "USW2-",
  "eu-west-1": "EU-", "eu-west-2": "EUW2-", "eu-west-3": "EUW3-", "eu-central-1": "EUC1-", "eu-north-1": "EUN1-",
  "eu-south-1": "EUS1-", "ap-southeast-1": "APS1-", "ap-southeast-2": "APS2-", "ap-northeast-1": "APN1-",
  "ap-south-1": "APS3-", "ca-central-1": "CAN1-", "sa-east-1": "SAE1-",
}

export const LOCATION: Record<string, string> = {
  "us-east-1": "US East (N. Virginia)", "us-east-2": "US East (Ohio)", "us-west-1": "US West (N. California)",
  "us-west-2": "US West (Oregon)", "eu-west-1": "EU (Ireland)", "eu-west-2": "EU (London)", "eu-west-3": "EU (Paris)",
  "eu-central-1": "EU (Frankfurt)", "eu-north-1": "EU (Stockholm)", "eu-south-1": "EU (Milan)",
  "ap-southeast-1": "Asia Pacific (Singapore)", "ap-southeast-2": "Asia Pacific (Sydney)",
  "ap-northeast-1": "Asia Pacific (Tokyo)", "ap-south-1": "Asia Pacific (Mumbai)",
  "ca-central-1": "Canada (Central)", "sa-east-1": "South America (Sao Paulo)",
}

export const regionKnown = (region: string) => region in LOCATION

// The region is written in the plan in three places; trust them in this order:
// the provider block, a `region` variable, then the region the provider put on a planned resource.
export function detectRegion(plan: any): string | undefined {
  const fromProvider = plan?.configuration?.provider_config?.aws?.expressions?.region?.constant_value
  const fromVariable = plan?.variables?.region?.value
  const fromResource = plannedResources(plan).map((r) => r.values.region).find((x) => typeof x === "string" && x in LOCATION)
  return [fromProvider, fromVariable, fromResource].find((x) => typeof x === "string" && x in LOCATION)
}

const round = (n: number) => Math.round(n * 100) / 100

export async function forecast(plan: any, region: string, rawPrice: PriceFn, usage: { natGbPerMonth?: number } = {}): Promise<Forecast> {
  // The same query is asked for every node of a group and every volume of a size: one lookup each, not one per resource.
  const memo = new Map<string, Promise<number | undefined>>()
  const price: PriceFn = (q) => {
    const key = JSON.stringify([q.service, q.region, q.unit, Object.entries(q.filters).sort()])
    if (!memo.has(key)) memo.set(key, rawPrice(q))
    return memo.get(key)!
  }
  const prefix = USAGE_PREFIX[region] ?? ""
  const lines: Line[] = []
  const unpriced = new Map<string, number>()
  const usageDriven: string[] = []

  const add = (item: string, quantity: number, unit: string, perUnit: number | undefined, hoursBased: boolean, source: string, qtyText: string) => {
    if (perUnit === undefined) return unpriced.set(item, (unpriced.get(item) ?? 0) + 1)
    lines.push({ item, quantity: qtyText, unit, monthly: round(quantity * perUnit * (hoursBased ? HOURS_PER_MONTH : 1)), source })
  }

  const instancePrice = (type: string) =>
    price({
      service: "AmazonEC2", region, unit: "Hrs", label: `EC2 ${type}`,
      filters: { instanceType: type, operatingSystem: "Linux", tenancy: "Shared", preInstalledSw: "NA", capacitystatus: "Used" },
    })

  const resources = plannedResources(plan)
  for (const r of resources) {
    const v = r.values
    if (r.type === "aws_eks_cluster") {
      const p = await price({ service: "AmazonEKS", region, unit: "Hrs", label: "EKS control plane", filters: { usagetype: `${prefix}AmazonEKS-Hours:perCluster` } })
      add(`${r.address} (EKS control plane)`, 1, "$/h", p, true, "Price List API", `1 × ${HOURS_PER_MONTH} h`)
    } else if (r.type === "aws_instance") {
      const type = v.instance_type
      if (!type) { unpriced.set(`${r.address} (instance_type unknown at plan time)`, 1); continue }
      if (v.tenancy === "dedicated" || v.tenancy === "host") { unpriced.set(`${r.address} (${v.tenancy} tenancy is priced differently)`, 1); continue }
      add(`${r.address} (${type})`, 1, "$/h", await instancePrice(type), true, "Price List API", `1 × ${HOURS_PER_MONTH} h`)
      // The disks written inside the instance block are billed too, and used to be left out of a "floor" without a word.
      const inside = [...(v.root_block_device ?? []), ...(v.ebs_block_device ?? [])] as any[]
      if (!inside.length) usageDriven.push(`${r.address}: root disk size is not in the plan (the AMI sets it), so its storage is not included`)
      for (const [n, d] of inside.entries()) {
        const size = d?.volume_size, kind = d?.volume_type ?? "gp3"
        if (typeof size !== "number") { unpriced.set(`${r.address} (disk ${n + 1}: size unknown at plan time)`, 1); continue }
        const p = await price({ service: "AmazonEC2", region, unit: "GB-Mo", label: `EBS ${kind}`, filters: { productFamily: "Storage", volumeApiName: kind } })
        add(`${r.address} (disk ${n + 1}: ${size} GB ${kind})`, size, "$/GB-month", p, false, "Price List API", `${size} GB`)
      }
    } else if (r.type === "aws_eks_node_group") {
      const type = (v.instance_types ?? [])[0]
      const count = v.scaling_config?.[0]?.desired_size
      if (!type || count === undefined) { unpriced.set(`${r.address} (node type or desired_size unknown at plan time)`, 1); continue }
      add(`${r.address} (${count} × ${type})`, count, "$/h", await instancePrice(type), true, "Price List API", `${count} × ${HOURS_PER_MONTH} h`)
    } else if (r.type === "aws_nat_gateway") {
      const p = await price({ service: "AmazonEC2", region, unit: "Hrs", label: "NAT gateway hour", filters: { productFamily: "NAT Gateway", usagetype: `${prefix}NatGateway-Hours` } })
      add(`${r.address} (NAT gateway, hourly)`, 1, "$/h", p, true, "Price List API", `1 × ${HOURS_PER_MONTH} h`)
      if (usage.natGbPerMonth === undefined) usageDriven.push(`${r.address}: NAT data processing is per GB — pass nat_gb_per_month to include it`)
      else {
        const g = await price({ service: "AmazonEC2", region, unit: "GB", label: "NAT gateway data", filters: { productFamily: "NAT Gateway", usagetype: `${prefix}NatGateway-Bytes` } })
        add(`${r.address} (NAT data, ${usage.natGbPerMonth} GB)`, usage.natGbPerMonth, "$/GB", g, false, "Price List API + your usage figure", `${usage.natGbPerMonth} GB`)
      }
    } else if (r.type === "aws_lb" || r.type === "aws_alb") {
      const kind = v.load_balancer_type ?? "application"
      const family = kind === "network" ? "Load Balancer-Network" : kind === "application" ? "Load Balancer-Application" : undefined
      if (!family) { unpriced.set(`${r.address} (${kind} load balancer)`, 1); continue }
      const p = await price({ service: "AmazonEC2", region, unit: "Hrs", label: `${kind} LB hour`, filters: { productFamily: family, usagetype: `${prefix}LoadBalancerUsage` } })
      add(`${r.address} (${kind} LB, hourly)`, 1, "$/h", p, true, "Price List API", `1 × ${HOURS_PER_MONTH} h`)
      usageDriven.push(`${r.address}: ${kind === "network" ? "NLCU" : "LCU"} charges depend on traffic and are not included`)
    } else if (r.type === "aws_ebs_volume") {
      const size = v.size, type = v.type ?? "gp3"
      if (typeof size !== "number") { unpriced.set(`${r.address} (size unknown at plan time)`, 1); continue }
      const p = await price({ service: "AmazonEC2", region, unit: "GB-Mo", label: `EBS ${type}`, filters: { productFamily: "Storage", volumeApiName: type } })
      add(`${r.address} (${size} GB ${type})`, size, "$/GB-month", p, false, "Price List API", `${size} GB`)
      if (v.iops || v.throughput) usageDriven.push(`${r.address}: provisioned IOPS/throughput (${[v.iops && `${v.iops} IOPS`, v.throughput && `${v.throughput} MB/s`].filter(Boolean).join(", ")}) are billed on top of the per-GB price and are not included`)
    } else if (r.type === "aws_eip") {
      const p = await price({ service: "AmazonVPC", region, unit: "Hrs", label: "public IPv4", filters: { usagetype: `${prefix}PublicIPv4:InUseAddress` } })
      add(`${r.address} (public IPv4)`, 1, "$/h", p, true, "Price List API", `1 × ${HOURS_PER_MONTH} h`)
    } else if (r.type.startsWith("aws_") && !IGNORED_FREE.has(r.type)) {
      unpriced.set(r.type, (unpriced.get(r.type) ?? 0) + 1)
    }
  }

  const total = round(lines.reduce((sum, l) => sum + l.monthly, 0))
  return {
    region, lines, total, usageDriven,
    unpriced: [...unpriced].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)),
  }
}

// Resources that cost nothing by themselves; listing them as "unpriced" would bury the real gaps.
const IGNORED_FREE = new Set([
  "aws_vpc", "aws_subnet", "aws_route_table", "aws_route", "aws_route_table_association", "aws_internet_gateway",
  "aws_security_group", "aws_security_group_rule", "aws_vpc_security_group_ingress_rule", "aws_vpc_security_group_egress_rule",
  "aws_iam_role", "aws_iam_policy", "aws_iam_role_policy", "aws_iam_role_policy_attachment", "aws_iam_instance_profile",
  "aws_iam_openid_connect_provider", "aws_eks_access_entry", "aws_eks_access_policy_association", "aws_network_acl",
  "aws_network_acl_rule", "aws_vpc_endpoint_route_table_association", "aws_ec2_tag", "aws_key_pair",
])

export function render(f: Forecast): string {
  const out = [`Forecast for the planned end state in ${f.region} (On-Demand list prices, Linux and shared tenancy assumed, ${HOURS_PER_MONTH} h/month; Windows, Spot, reserved or Savings Plans pricing are not modelled):`, ""]
  for (const l of f.lines) out.push(`  $${l.monthly.toFixed(2).padStart(9)}/month  ${l.item}  [${l.quantity}; ${l.source}]`)
  out.push("", `TOTAL, fixed charges only: $${f.total.toFixed(2)}/month`)
  if (f.usageDriven.length) out.push("", "Not included — depend on usage:", ...f.usageDriven.map((u) => `  · ${u}`))
  if (f.unpriced.length) out.push("", "Not priced — no price lookup for these, so the total is a floor:", ...f.unpriced.map((u) => `  · ${u}`))
  return out.join("\n")
}
