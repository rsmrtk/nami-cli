import { tool } from "@rsmrtk/plugin"
import { CloudError, runCli } from "./_shared/cloud"
import { detectRegion, forecast, LOCATION, regionKnown, render, type PriceFn } from "./_shared/plan-cost"

// What a Terraform plan will cost per month, priced from the AWS Price List
// API — before `apply`, when changing course is free. AWS only; the Price List
// API is global and read-only, so this never changes anything.

// AWS writes the same unit as "Hrs" for EC2 and "Hours" for EKS.
const unitName = (unit: string) => (/^hours?$|^hrs$/i.test(unit) ? "hrs" : String(unit).toLowerCase())

// The Price List API lives in us-east-1 whatever region is being priced.
const livePrice: PriceFn = async (q) => {
  const filters = [`Type=TERM_MATCH,Field=location,Value=${LOCATION[q.region]}`, ...Object.entries(q.filters).map(([k, v]) => `Type=TERM_MATCH,Field=${k},Value=${v}`)]
  const payload = await runCli(["aws", "pricing", "get-products", "--region", "us-east-1", "--service-code", q.service, "--filters", ...filters, "--max-results", "20", "--output", "json"])
  for (const raw of payload?.PriceList ?? []) {
    const product = typeof raw === "string" ? JSON.parse(raw) : raw
    for (const term of Object.values<any>(product.terms?.OnDemand ?? {})) {
      for (const dim of Object.values<any>(term.priceDimensions ?? {})) {
        const usd = parseFloat(dim.pricePerUnit?.USD ?? "NaN")
        // Skip free-tier tiers ($0) and any dimension quoted in a different unit.
        if (Number.isFinite(usd) && usd > 0 && unitName(dim.unit) === unitName(q.unit)) return usd
      }
    }
  }
  return undefined
}

export default tool({
  description: `Monthly cost of a Terraform plan, priced before it is applied. Reads the JSON of a plan (terraform show -json <planfile>) and prices EKS control planes, EC2 and node-group instances, NAT gateways, load balancers, EBS volumes and public IPv4 from the AWS Price List API. Reports what it could not price and which charges depend on usage (NAT data, LCUs) instead of guessing them, so the total is a floor, never an estimate dressed up as a bill.`,
  args: {
    plan_json: tool.schema.string().describe("Path to the plan JSON file, produced with: terraform show -json <planfile> > plan.json"),
    region: tool.schema.string().describe("AWS region the plan deploys to, e.g. eu-north-1.").optional(),
    nat_gb_per_month: tool.schema.number().describe("Expected NAT gateway traffic in GB/month. Only pass what the user told you or a measured figure.").optional(),
  },
  async execute(args) {
    const file = Bun.file(args.plan_json)
    if (!(await file.exists())) return `plan file not found: ${args.plan_json}. Create it with: terraform show -json <planfile> > plan.json`
    const plan = await file.json().catch(() => undefined)
    if (!plan?.planned_values) return `${args.plan_json} is not a Terraform plan in JSON form (no planned_values). Use: terraform show -json <planfile>`
    const region = args.region ?? detectRegion(plan) ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION
    if (!region || !regionKnown(region)) return `Cannot tell which region to price (got ${region ?? "none"}). Pass region, one of: ${Object.keys(LOCATION).join(", ")}.`
    try {
      return render(await forecast(plan, region, livePrice, { natGbPerMonth: args.nat_gb_per_month }))
    } catch (error) {
      if (error instanceof CloudError) return error.message
      throw error
    }
  },
})
