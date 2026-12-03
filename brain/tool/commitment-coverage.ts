import { tool } from "@nami/plugin"
import { CloudError, lookbackDays, runCli, money, monthWindows } from "./_shared/cloud"
import { PROVIDERS, detectProvider } from "./_shared/clouds"

// Ported from naki-cli (naki/agent/tools/commitment_coverage.py) — AWS
// path only. GCP (Committed Use Discounts + Recommender) and Azure
// (Reservations + Advisor) each need their own module that isn't ported.

// A figure that is missing is NOT zero: "0.0% covered" and "no data" mean opposite things, so a missing value stays missing.
const num = (value: unknown): number | undefined => {
  const v = parseFloat(String(value))
  return Number.isFinite(v) ? v : undefined
}

export function reservationReport(payload: any): string {
  const hours = payload?.Total?.CoverageHours
  const covered = num(hours?.CoverageHoursPercentage)
  if (!hours || covered === undefined) return "  Reserved Instances: no coverage data returned (no eligible usage, or Cost Explorer has none for this window)"
  return `  RI coverage: ${covered.toFixed(1)}% of eligible hours\n  on-demand hours left uncovered: ${hours.OnDemandHours ?? "unknown"}`
}

// get-savings-plans-coverage returns one entry PER DAY (or per group). Taking the first entry reported the first day of the window
// as if it were the whole window. The entries are added up, and coverage is the share of spend, not an average of daily percentages.
export function savingsPlansCoverageReport(entries: any[]): string {
  if (!entries.length) return "  Savings Plans: no coverage data returned"
  let covered = 0
  let onDemand = 0
  let seen = 0
  for (const entry of entries) {
    const c = num(entry.Coverage?.SpendCoveredBySavingsPlans)
    const o = num(entry.Coverage?.OnDemandCost)
    if (c === undefined && o === undefined) continue
    covered += c ?? 0
    onDemand += o ?? 0
    seen++
  }
  if (!seen) return "  Savings Plans: the response had no spend figures"
  const total = covered + onDemand
  const share = total > 0 ? (covered / total) * 100 : 0
  return `  Savings Plans coverage: ${share.toFixed(1)}% of eligible spend, over ${seen} day(s) or groups\n  spend still at on-demand: ${money(onDemand)} of ${money(total)}`
}

// Zero utilization WITH a commitment is the worst case, not "no commitments": the two are told apart by the commitment itself.
export function utilizationReport(payload: any): string {
  const u = payload?.Total?.Utilization
  const commitment = num(u?.TotalCommitment)
  if (!u || commitment === undefined || commitment === 0) return "  Savings Plans utilization: no active commitments in this window"
  const percent = num(u.UtilizationPercentage)
  const unused = num(u.UnusedCommitment)
  const parts = [`  Savings Plans utilization: ${percent === undefined ? "unknown" : percent.toFixed(1) + "%"} of a ${money(commitment)} commitment`]
  if (unused !== undefined) parts.push(`  unused commitment: ${money(unused)} (paid for and not used)`)
  return parts.join("\n")
}

async function pages(command: string[], key: string): Promise<any[]> {
  const found: any[] = []
  let token: string | undefined
  let count = 0
  do {
    const payload = await runCli([...command, ...(token ? ["--next-token", token] : [])])
    found.push(...(payload?.[key] ?? []))
    token = payload?.NextToken || undefined
  } while (token && ++count < 50)
  return found
}

async function reservationCoverage(start: string, end: string): Promise<string> {
  return reservationReport(await runCli(["aws", "ce", "get-reservation-coverage", "--time-period", `Start=${start},End=${end}`, "--output", "json"]))
}

async function savingsPlansCoverage(start: string, end: string): Promise<string> {
  return savingsPlansCoverageReport(await pages(["aws", "ce", "get-savings-plans-coverage", "--time-period", `Start=${start},End=${end}`, "--output", "json"], "SavingsPlansCoverages"))
}

async function utilization(start: string, end: string): Promise<string> {
  return utilizationReport(await runCli(["aws", "ce", "get-savings-plans-utilization", "--time-period", `Start=${start},End=${end}`, "--output", "json"]))
}

export default tool({
  description: `How much steady-state usage is running at on-demand rates instead of under a Reserved Instance or Savings Plan, plus current utilization of what's already committed. This is money leaking quietly every month — predictable load paying the unpredictable price.`,
  args: {
    days: tool.schema.number().describe("Lookback window in days. Defaults to 30.").optional(),
    provider: tool.schema.enum(["aws", "gcp", "azure"]).describe("Which cloud. Omit to use whichever CLI is authenticated.").optional(),
  },
  async execute(args) {
    const checked = lookbackDays(args.days)
    if ("error" in checked) return { title: "commitment_coverage", output: `Error: ${checked.error}` }
    const days = checked.days
    const [, , start, end] = monthWindows(days)

    let provider = (args.provider || "").toLowerCase()
    let note = ""
    if (!PROVIDERS.includes(provider as any)) {
      if (provider === "gcp" || provider === "azure") {
        return { title: "commitment_coverage", output: `Error: ${provider} is not ported to box yet — only the AWS path has been carried over from naki-cli so far.` }
      }
      try {
        const [detected, why] = await detectProvider()
        provider = detected
        note = `(provider not given — checked ${provider.toUpperCase()}, chosen from: ${why})\n\n`
      } catch (exc: any) {
        return { title: "commitment_coverage", output: `Error: ${exc.message}` }
      }
    }

    const sections: string[] = []
    const checks: [string, () => Promise<string>][] = [
      ["Reserved Instances", () => reservationCoverage(start, end)],
      ["Savings Plans coverage", () => savingsPlansCoverage(start, end)],
      ["Savings Plans utilization", () => utilization(start, end)],
    ]
    for (const [title, check] of checks) {
      try {
        sections.push(`=== ${title} ===\n${await check()}`)
      } catch (exc: any) {
        if (exc instanceof CloudError) {
          sections.push(`=== ${title} ===\n  (skipped: ${exc.message})`)
        } else throw exc
      }
    }

    const header = `Commitment coverage, ${start} → ${end} (the last day or two may be incomplete in Cost Explorer)`
    const footer = "\n\nLow coverage on steady workloads is the gap worth closing; low utilization means existing commitments are oversized. Both are quotable from this data."
    return { title: "commitment_coverage", output: note + `${header}\n\n${sections.join("\n\n")}${footer}` }
  },
})
