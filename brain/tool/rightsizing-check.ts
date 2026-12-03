import { tool } from "@nami/plugin"
import { CloudError, runCli, money } from "./_shared/cloud"
import { PROVIDERS, detectProvider } from "./_shared/clouds"

// Ported from naki-cli (naki/agent/tools/rightsizing_check.py) — AWS path
// only (Compute Optimizer). GCP's machine-type/Cloud SQL Recommender and
// Azure Advisor's sizing section are not ported.

// The option whose saving is quoted is the option whose size is shown. Before, the saving came from the BEST option and the target
// from the FIRST one, so a line could read "m5.xlarge, saves $90" when $90 belonged to a different size.
export function bestOption(recommendation: any): { type: string; saving: number } | undefined {
  let best: { type: string; saving: number } | undefined
  for (const option of recommendation.recommendationOptions ?? []) {
    const value = parseFloat(option.savingsOpportunity?.estimatedMonthlySavings?.value)
    const saving = Number.isFinite(value) ? value : 0
    if (!best || saving > best.saving) best = { type: option.instanceType ?? "?", saving }
  }
  return best
}

// "OVER_PROVISIONED", "Overprovisioned" and "over-provisioned" are the same finding in different versions of the API.
const normalise = (finding: unknown) => String(finding ?? "").toUpperCase().replace(/[^A-Z]/g, "")

export function renderRecommendations(recommendations: any[], finding: string): string {
  const wanted = normalise(finding)
  const matching = recommendations.filter((r) => normalise(r.finding) === wanted)
  if (!matching.length) {
    const seen = [...new Set(recommendations.map((r) => String(r.finding ?? "?")))]
    return `(no instances currently marked ${finding}${seen.length ? `; the findings returned were: ${seen.join(", ")}` : ""})`
  }

  const saves = wanted === "OVERPROVISIONED"
  const withBest = matching.map((rec) => ({ rec, best: bestOption(rec) }))
  withBest.sort((a, b) => (b.best?.saving ?? 0) - (a.best?.saving ?? 0))
  // the total covers every instance found, not only the twenty printed
  const total = withBest.reduce((sum, { best }) => sum + (best?.saving ?? 0), 0)
  const lines = withBest.slice(0, 20).map(({ rec, best }) => {
    const name = rec.instanceName || String(rec.instanceArn ?? "?").split("/").pop()
    const target = best ? String(best.type) : "(no recommended size)"
    const tail = saves ? `~${money(best?.saving ?? 0)}/mo` : "a different size, not a saving"
    return `  ${String(name).padEnd(28)} ${String(rec.currentInstanceType ?? "?").padEnd(14)} → ${target.padEnd(14)} ${tail}`
  })
  if (matching.length > 20) lines.push(`  … and ${matching.length - 20} more (counted in the total)`)

  const footer = saves ? `\n\nEstimated total: ~${money(total)}/mo if every one is resized. Compute Optimizer's own estimate, from its measured utilization; one region only.` : "\n\nNo saving is quoted for this finding."
  return `${matching.length} instance(s) marked ${finding}\n${lines.join("\n")}${footer}`
}

export default tool({
  description: `AWS Compute Optimizer's rightsizing findings: which instances are over-provisioned for their actual measured utilization, and what the recommended size would save. Utilization-backed, so the saving is defensible rather than a hunch about instance sizes.`,
  args: {
    finding: tool.schema.string().describe("Filter: OVER_PROVISIONED (default), UNDER_PROVISIONED, or OPTIMIZED.").optional(),
    region: tool.schema.string().describe("AWS region. Defaults to the CLI's configured region.").optional(),
    provider: tool.schema.enum(["aws", "gcp", "azure"]).describe("Which cloud. Omit to use whichever CLI is authenticated.").optional(),
  },
  async execute(args) {
    const finding = (args.finding || "OVER_PROVISIONED").toUpperCase()

    let provider = (args.provider || "").toLowerCase()
    let note = ""
    if (!PROVIDERS.includes(provider as any)) {
      if (provider === "gcp" || provider === "azure") {
        return { title: "rightsizing_check", output: `Error: ${provider} is not ported to box yet — only the AWS path has been carried over from naki-cli so far.` }
      }
      try {
        const [detected, why] = await detectProvider()
        provider = detected
        note = `(provider not given — checked ${provider.toUpperCase()}, chosen from: ${why})\n\n`
      } catch (exc: any) {
        return { title: "rightsizing_check", output: `Error: ${exc.message}` }
      }
    }

    const cmd = ["aws", "compute-optimizer", "get-ec2-instance-recommendations", "--output", "json"]
    if (args.region) cmd.push("--region", args.region)

    let payload: any
    try {
      const all: any[] = []
      let token: string | undefined
      let count = 0
      do {
        const page = await runCli([...cmd, ...(token ? ["--next-token", token] : [])])
        all.push(...(page?.instanceRecommendations ?? []))
        token = page?.nextToken || undefined
      } while (token && ++count < 50)
      payload = { instanceRecommendations: all }
    } catch (exc: any) {
      let message = exc instanceof CloudError ? exc.message : String(exc.message ?? exc)
      if (/optinrequired|not opted in|opt[- ]in/i.test(message)) {
        message += " — Compute Optimizer has to be opted into per account before it returns findings."
      }
      return { title: "rightsizing_check", output: `Error: ${message}` }
    }

    const recommendations = payload?.instanceRecommendations ?? []
    return { title: "rightsizing_check", output: note + renderRecommendations(recommendations, finding) }
  },
})
