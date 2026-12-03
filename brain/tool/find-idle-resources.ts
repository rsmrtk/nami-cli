import { tool } from "@nami/plugin"
import { CloudError, runCli, money } from "./_shared/cloud"
import { PROVIDERS, detectProvider } from "./_shared/clouds"
import * as Patterns from "./_shared/patterns"

// Ported from naki-cli (naki/agent/tools/find_idle_resources.py) — AWS
// path only. GCP (Recommender projections) and Azure (Advisor + the
// stopped-vs-deallocated distinction) are each a real sub-system in naki
// that hasn't been ported; asking for them returns an explicit error.

const FALLBACK_PRICES = { gp3_gb_month: 0.08, eip_month: 3.6, alb_month: 16.2 }

async function prices(): Promise<[typeof FALLBACK_PRICES, string]> {
  let pattern: Patterns.Pattern | null = null
  try {
    pattern = await Patterns.get("aws-idle-classics")
  } catch {
    // a pack problem is reported, never fatal to a read-only sweep
  }
  if (!pattern) return [{ ...FALLBACK_PRICES }, "(prices: built-in defaults, no pattern pack found)"]
  try {
    return [
      {
        gp3_gb_month: Patterns.price(pattern, "gp3_gb_month"),
        eip_month: Patterns.price(pattern, "eip_month"),
        alb_month: Patterns.price(pattern, "alb_month"),
      },
      Patterns.caveat(pattern),
    ]
  } catch {
    return [{ ...FALLBACK_PRICES }, "(prices: built-in defaults, pattern pack incomplete)"]
  }
}

// Each check returns what it found, the monthly cost it can stand behind, and what it could NOT look at. The cost is summed over
// EVERYTHING found, not over the twenty lines shown, and a resource that could not be priced is said to be unpriced, never
// given an invented size.
type Check = { body: string; cost: number; notes?: string[] }

export const SHOWN = 20

export function unattachedVolumesReport(volumes: any[], p: typeof FALLBACK_PRICES): Check {
  if (!volumes.length) return { body: "  none", cost: 0 }
  const cost = volumes.reduce((sum, v) => sum + (v.Size ?? 0) * p.gp3_gb_month, 0)
  const lines = volumes.slice(0, SHOWN).map((v: any) => `  ${String(v.VolumeId ?? "?").padEnd(24)} ${String(v.Size ?? 0).padStart(5)} GiB  ${String(v.VolumeType ?? "?").padEnd(5)} ~${money((v.Size ?? 0) * p.gp3_gb_month)}/mo  created ${String(v.CreateTime ?? "?").slice(0, 10)}`)
  if (volumes.length > SHOWN) lines.push(`  … and ${volumes.length - SHOWN} more (counted in the total)`)
  const notGp3 = volumes.filter((v: any) => v.VolumeType && v.VolumeType !== "gp3").length
  return { body: lines.join("\n"), cost, notes: notGp3 ? [`${notGp3} volume(s) are not gp3 but are priced at the gp3 rate: io1/io2 cost more, st1/sc1 less`] : [] }
}

async function unattachedVolumes(scope: string[], p: typeof FALLBACK_PRICES): Promise<Check> {
  const payload = await runCli(["aws", "ec2", "describe-volumes", "--filters", "Name=status,Values=available", "--output", "json", ...scope])
  return unattachedVolumesReport(payload?.Volumes ?? [], p)
}

async function unassociatedIps(scope: string[], p: typeof FALLBACK_PRICES): Promise<Check> {
  const payload = await runCli(["aws", "ec2", "describe-addresses", "--output", "json", ...scope])
  const idle = (payload?.Addresses ?? []).filter((a: any) => !a.AssociationId)
  if (!idle.length) return { body: "  none", cost: 0 }
  const lines = idle.slice(0, SHOWN).map((a: any) => `  ${String(a.PublicIp ?? "?").padEnd(18)} allocation ${a.AllocationId ?? "?"}`)
  if (idle.length > SHOWN) lines.push(`  … and ${idle.length - SHOWN} more (counted in the total)`)
  return { body: lines.join("\n"), cost: idle.length * p.eip_month }
}

// The disks of a stopped instance are billed, and the instance itself is not. The size of each disk is READ (describe-volumes), not
// assumed: an earlier version priced every disk as 30 GiB, which turned a guess into a dollar figure.
export const volumeIdsOf = (instances: any[]): string[] => [...new Set(instances.flatMap((i: any) => (i.BlockDeviceMappings ?? []).map((m: any) => m.Ebs?.VolumeId).filter(Boolean)))] as string[]

export function stoppedInstancesReport(instances: any[], sizes: Map<string, number>, unread: number, p: typeof FALLBACK_PRICES): Check {
  if (!instances.length) return { body: "  none", cost: 0 }
  const gb = [...sizes.values()].reduce((a, b) => a + b, 0)
  const lines = instances.slice(0, SHOWN).map((i: any) => {
    const ids: string[] = (i.BlockDeviceMappings ?? []).map((m: any) => m.Ebs?.VolumeId).filter(Boolean)
    const name = (i.Tags ?? []).find((t: any) => t.Key === "Name")?.Value ?? ""
    const own = ids.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0)
    return `  ${String(i.InstanceId ?? "?").padEnd(22)} ${String(i.InstanceType ?? "?").padEnd(14)} ${ids.length} volume(s), ${own} GiB  ${name}`
  })
  if (instances.length > SHOWN) lines.push(`  … and ${instances.length - SHOWN} more (counted in the total)`)
  const notes = [`${gb} GiB of attached disks, priced at the gp3 rate`]
  if (unread) notes.push(`${unread} disk(s) could not be read, so they are NOT in the cost`)
  return { body: lines.join("\n"), cost: gb * p.gp3_gb_month, notes }
}

async function stoppedInstances(scope: string[], p: typeof FALLBACK_PRICES): Promise<Check> {
  const payload = await runCli(["aws", "ec2", "describe-instances", "--filters", "Name=instance-state-name,Values=stopped", "--output", "json", ...scope])
  const instances = (payload?.Reservations ?? []).flatMap((r: any) => r.Instances ?? [])
  const ids = volumeIdsOf(instances)
  const sizes = new Map<string, number>()
  let unread = 0
  for (let at = 0; at < ids.length; at += 100) {
    const chunk = ids.slice(at, at + 100)
    try {
      const found = await runCli(["aws", "ec2", "describe-volumes", "--volume-ids", ...chunk, "--output", "json", ...scope])
      for (const v of found?.Volumes ?? []) sizes.set(v.VolumeId, v.Size ?? 0)
      unread += chunk.filter((id) => !sizes.has(id)).length
    } catch (exc) {
      if (!(exc instanceof CloudError)) throw exc
      unread += chunk.length
    }
  }
  return stoppedInstancesReport(instances, sizes, unread, p)
}

async function emptyLoadBalancers(scope: string[], p: typeof FALLBACK_PRICES): Promise<Check> {
  const payload = await runCli(["aws", "elbv2", "describe-load-balancers", "--output", "json", ...scope])
  const balancers = payload?.LoadBalancers ?? []
  if (!balancers.length) return { body: "  none", cost: 0 }

  const idle: any[] = []
  let unchecked = 0
  for (const balancer of balancers) {
    try {
      const groups = await runCli(["aws", "elbv2", "describe-target-groups", "--load-balancer-arn", balancer.LoadBalancerArn, "--output", "json", ...scope])
      if (!groups?.TargetGroups?.length) idle.push(balancer)
    } catch (exc) {
      if (exc instanceof CloudError) {
        unchecked++ // not skipped silently: the report says how many could not be looked at
        continue
      }
      throw exc
    }
  }
  const notes = [`priced at the application load balancer rate for every type (network and gateway balancers differ)`]
  if (unchecked) notes.push(`${unchecked} of ${balancers.length} balancer(s) could not be checked (no permission or an error), so this list may be incomplete`)
  if (!idle.length) return { body: "  none found", cost: 0, notes }
  const lines = idle.map((b) => `  ${String(b.LoadBalancerName ?? "?").padEnd(32)} ${b.Type ?? "?"}  ~${money(p.alb_month)}/mo`)
  return { body: lines.join("\n"), cost: idle.length * p.alb_month, notes }
}

export default tool({
  description: `Sweep a cloud account for the classics that quietly bill forever: unattached disks, reserved-but-unused IPs, stopped-yet-still-charged instances, load balancers with no targets. Returns what exists, never a guess that something might be idle.`,
  args: {
    provider: tool.schema.enum(["aws", "gcp", "azure"]).describe("Which cloud to sweep. Omit to use whichever CLI is authenticated.").optional(),
    region: tool.schema.string().describe("AWS region. Defaults to the CLI's configured region.").optional(),
    profile: tool.schema.string().describe("AWS profile, which is how a specific account is selected.").optional(),
  },
  async execute(args) {
    let provider = (args.provider || "").toLowerCase()
    let note = ""
    if (!PROVIDERS.includes(provider as any)) {
      if (provider === "gcp" || provider === "azure") {
        return { title: "find_idle_resources", output: `Error: ${provider} is not ported to box yet — only the AWS path has been carried over from naki-cli so far.` }
      }
      try {
        const [detected, why] = await detectProvider()
        provider = detected
        note = `(provider not given — swept ${provider.toUpperCase()}, chosen from: ${why})\n\n`
      } catch (exc: any) {
        return { title: "find_idle_resources", output: `Error: ${exc.message}` }
      }
    }

    const scope: string[] = []
    if (args.profile) scope.push("--profile", args.profile)
    if (args.region) scope.push("--region", args.region)

    const [p, caveat] = await prices()
    const sections: string[] = []
    let total = 0

    const checks: [string, (s: string[], p: typeof FALLBACK_PRICES) => Promise<Check>][] = [
      ["unattached EBS volumes", unattachedVolumes],
      ["unassociated Elastic IPs", unassociatedIps],
      ["stopped instances (storage still billed)", stoppedInstances],
      ["load balancers with no target groups", emptyLoadBalancers],
    ]
    const skipped: string[] = []
    for (const [title, check] of checks) {
      try {
        const found = await check(scope, p)
        total += found.cost
        const suffix = found.cost ? `  [~${money(found.cost)}/mo]` : ""
        sections.push(`=== ${title}${suffix} ===\n${found.body}${(found.notes ?? []).map((n) => `\n  note: ${n}`).join("")}`)
      } catch (exc: any) {
        if (exc instanceof CloudError) {
          sections.push(`=== ${title} ===\n  (skipped: ${exc.message})`)
          skipped.push(title)
        } else throw exc
      }
    }

    const footer = `\n\nRough recoverable: ~${money(total)}/mo at public on-demand rates${skipped.length ? `, NOT counting ${skipped.length} check(s) that were skipped (${skipped.join("; ")})` : ""}. The rates are fixed defaults, not your region's price list. Confirm against the billing API (cost_diagnose) before quoting it. ${caveat}`
    return { title: "find_idle_resources", output: note + sections.join("\n\n") + footer }
  },
})
