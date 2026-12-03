import { tool } from "@nami/plugin"
import { money } from "./_shared/cloud"
import { settings } from "./_shared/settings"

// Ported from naki-cli (naki/agent/tools/k8s_cost_breakdown.py) — full
// fidelity, no cloud CLI dependency to scope down: just HTTP to a
// Kubecost- or OpenCost-compatible allocation API.

const GAPS: Record<string, string> = {
  __idle__: "idle capacity (paid for, used by no workload)",
  __unallocated__: "unallocated (cost the tool could not attribute)",
  __unmounted__: "unmounted volumes (disks nothing uses)",
}

// With accumulate=true there is one set; without it there is one per day and the last used to be taken as if it were the whole
// window. All sets are added up by name.
export function summarizeAllocation(payload: any, aggregate: string): string {
  const data = payload?.data
  if (!data) return "(allocation API returned no data for this window)"

  const sets: Record<string, any>[] = (Array.isArray(data) ? data : [data]).filter((s) => typeof s === "object" && s !== null && Object.keys(s).length)
  if (!sets.length) return "(no allocations in this window)"

  const byName = new Map<string, Record<string, number>>()
  for (const set of sets) {
    for (const [name, entry] of Object.entries<any>(set)) {
      if (typeof entry !== "object" || entry === null) continue
      const parts = Object.fromEntries(["cpuCost", "ramCost", "gpuCost", "pvCost", "networkCost", "loadBalancerCost", "sharedCost", "externalCost"].map((k) => [k, parseFloat(entry[k]) || 0]))
      const stated = parseFloat(entry.totalCost)
      // a stated total wins; otherwise the parts are added, and that is said to be a sum of parts
      const total = Number.isFinite(stated) ? stated : Object.values(parts).reduce((a, b) => a + b, 0)
      const row = byName.get(name) ?? { total: 0, cpuCost: 0, ramCost: 0, gpuCost: 0, pvCost: 0, networkCost: 0, loadBalancerCost: 0, sharedCost: 0, externalCost: 0 }
      row.total += total
      for (const [k, v] of Object.entries(parts)) row[k] = (row[k] ?? 0) + v
      byName.set(name, row)
    }
  }
  if (!byName.size) return "(no cost rows in this window)"

  const rows = [...byName].sort((a, b) => b[1]!.total - a[1]!.total)
  const grandTotal = rows.reduce((sum, [, r]) => sum + r.total!, 0)
  const gaps = rows.filter(([name]) => name in GAPS)
  const idle = byName.get("__idle__")?.total ?? 0

  const lines = [`total: ${money(grandTotal)} across ${rows.length} ${aggregate}(s)${sets.length > 1 ? ` (${sets.length} windows added up)` : ""}`]
  if (idle > 0 && grandTotal > 0) lines.push(`idle capacity is ${((idle / grandTotal) * 100).toFixed(1)}% of the total: capacity nobody used, not a workload's cost`)
  lines.push("")
  for (const [name, r] of rows.slice(0, 20)) {
    const share = grandTotal ? (r.total! / grandTotal) * 100 : 0
    // GPU, volumes and network are shown too: on a cluster with GPUs, "cpu / ram" alone hides the largest line of the bill
    const bits = [`cpu ${money(r.cpuCost!)}`, `ram ${money(r.ramCost!)}`]
    if (r.gpuCost) bits.push(`gpu ${money(r.gpuCost)}`)
    if (r.pvCost) bits.push(`disk ${money(r.pvCost)}`)
    if (r.networkCost) bits.push(`network ${money(r.networkCost)}`)
    lines.push(`  ${(GAPS[name] ?? name).padEnd(34)} ${money(r.total!).padStart(12)}  ${share.toFixed(1).padStart(5)}%   ${bits.join(" / ")}`)
  }
  if (rows.length > 20) lines.push(`  … and ${rows.length - 20} more (counted in the total)`)
  if (gaps.length) lines.push("", `${gaps.length} row(s) above are not workloads: idle, unallocated or unmounted cost.`)
  return lines.join("\n")
}

// Kubecost and OpenCost serve the same allocation data at different paths.
// Found by deploying OpenCost: /model/allocation is Kubecost's, and
// OpenCost answered it with a 404. Tried in order, first one that responds
// wins.
const ALLOCATION_PATHS = ["/model/allocation", "/allocation/compute", "/allocation"]

export default tool({
  description: `Cost per namespace / workload inside a shared Kubernetes cluster, via a Kubecost- or OpenCost-compatible API. A cloud bill says 'EKS: $18k'; this says which team's namespace spent it, which is the only version anyone can act on.`,
  args: {
    window: tool.schema.string().describe("Kubecost window: '1d', '7d', '30d'. Defaults to '7d'.").optional(),
    aggregate: tool.schema.string().describe("namespace (default), controller, deployment, or label:team.").optional(),
  },
  async execute(args) {
    if (!settings.kubecostUrl) {
      return {
        title: "k8s_cost_breakdown",
        output:
          "Error: no Kubecost/OpenCost endpoint configured. Set NAKI_KUBECOST_URL (e.g. http://localhost:9003 after `kubectl port-forward -n opencost svc/opencost 9003:9003`, or :9090 for Kubecost's cost-analyzer) and try again.",
      }
    }

    const window = args.window || "7d"
    const aggregate = args.aggregate || "namespace"
    const base = settings.kubecostUrl.replace(/\/+$/, "")
    const params = new URLSearchParams({ window, aggregate, accumulate: "true" })

    const attempts: string[] = []
    let payload: any = null
    let servedBy = ""
    for (const path of ALLOCATION_PATHS) {
      let response: Response
      try {
        response = await fetch(`${base}${path}?${params}`, { signal: AbortSignal.timeout(45_000) })
      } catch (exc: any) {
        return { title: "k8s_cost_breakdown", output: `Error querying the allocation API at ${base}: ${exc.message}` }
      }
      if (response.status === 404) {
        attempts.push(`${path} → 404`)
        continue
      }
      try {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        payload = await response.json()
      } catch (exc: any) {
        attempts.push(`${path} → ${exc.message}`)
        continue
      }
      servedBy = path.startsWith("/model") ? "Kubecost" : "OpenCost"
      break
    }

    if (payload === null) {
      return {
        title: "k8s_cost_breakdown",
        output: `Error: no allocation API answered at ${base}. Tried: ${attempts.join("; ")}. Check that NAKI_KUBECOST_URL points at a Kubecost cost-analyzer or an OpenCost service.`,
      }
    }

    const header = `Kubernetes cost by ${aggregate}, window ${window}`
    const source = `source: ${servedBy} at ${base} — cluster attribution, not billing data. Reconcile the total against the bill with cost_diagnose before quoting it.`
    return { title: "k8s_cost_breakdown", output: `${header}\n\n${summarizeAllocation(payload, aggregate)}\n\n${source}` }
  },
})
