import { tool } from "@nami/plugin"

// EC2 prices from the ec2.shop JSON feed, which republishes the AWS Price List. It is a third-party mirror, not AWS itself, and the
// answer says so with the date, so a figure taken from here is "checked against a mirror of the price list", never "from AWS".
// Only EC2 instance types: EBS, NAT, data transfer, Bedrock, RDS and the rest are NOT covered and must be marked as estimates.
const REGION = /^[a-z]{2}-[a-z]+-\d$/
const TYPE = /^[a-z0-9]+\.[a-z0-9-]+$/

type Row = { InstanceType: string; Cost: number; SpotPrice: string; Reserved1yPrice: string; Reserved3yPrice: string; Memory?: string; VCPUS?: number }

export default tool({
  description: `Look up EC2 prices (on-demand, 1-year and 3-year reserved, spot, per hour in USD) for instance types in one region, from a mirror of the AWS Price List. Use it instead of quoting prices from memory. It covers EC2 instances only: for EBS, NAT, data transfer, Bedrock, managed databases, say the figure is an estimate. 'NA' for spot means the source returned no spot price, NOT that AWS does not offer it: say it that way.`,
  args: {
    instance_types: tool.schema.array(tool.schema.string()).describe("Instance types, e.g. ['g6e.2xlarge', 'c7i.2xlarge']."),
    region: tool.schema.string().describe("AWS region, default eu-central-1.").optional(),
  },
  async execute(args) {
    const region = args.region ?? "eu-central-1"
    const types = [...new Set(args.instance_types.map((t) => t.trim().toLowerCase()))]
    if (!REGION.test(region)) return { title: "aws-price", output: `"${region}" is not a region name (like eu-central-1).` }
    const bad = types.filter((t) => !TYPE.test(t))
    if (types.length === 0 || bad.length > 0) return { title: "aws-price", output: `Give instance types like g6e.2xlarge${bad.length ? `; not valid: ${bad.join(", ")}` : ""}.` }
    const url = `https://ec2.shop/?filter=${encodeURIComponent(types.join(","))}&region=${region}`
    const response = await fetch(url, { headers: { accept: "json" }, signal: AbortSignal.timeout(20_000) }).catch((error: Error) => error)
    if (response instanceof Error || !response.ok) {
      return { title: "aws-price", output: `The price source did not answer (${response instanceof Error ? response.message : `HTTP ${response.status}`}). Do not quote prices from memory as checked: mark them as estimates.` }
    }
    const rows = ((await response.json().catch(() => ({}))) as { Prices?: Row[] }).Prices ?? []
    const missing = types.filter((t) => !rows.some((r) => r.InstanceType === t))
    const num = (v: string | number) => (v === "NA" || v === "" || v === undefined ? "NA" : String(v))
    const table = ["type | on-demand | reserved 1y | reserved 3y | spot", ...rows.map((r) => `${r.InstanceType} | ${num(r.Cost)} | ${num(r.Reserved1yPrice)} | ${num(r.Reserved3yPrice)} | ${num(r.SpotPrice)}`)]
    return {
      title: `aws-price ${region}`,
      output: [
        `region ${region}, USD per hour, source: ec2.shop mirror of the AWS Price List, fetched ${new Date().toISOString().slice(0, 10)}`,
        ...table,
        missing.length ? `no row returned for: ${missing.join(", ")}` : "",
        "NA = the source gave no value (not proof AWS does not offer it). Reserved prices are no-upfront standard terms. Verify in the AWS Pricing Calculator before committing money.",
      ].filter(Boolean).join("\n"),
    }
  },
})
