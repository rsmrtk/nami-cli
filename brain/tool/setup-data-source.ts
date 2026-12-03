import { tool } from "@nami/plugin"
import { execFile } from "node:child_process"

// Turns on the data sources FinOps needs. Every one of these changes the
// account or the cluster, so the default is to show the exact commands and
// run nothing; `confirm: true` runs them, and the permission prompt still asks.

const PLANS = {
  "compute-optimizer": (region: string) => ({
    why: "Compute Optimizer is AWS's own over-provisioning verdict; rightsizing-check refuses to run without it.",
    steps: [["aws", "compute-optimizer", "update-enrollment-status", "--status", "Active", "--region", region]],
    after: "Recommendations appear after ~12–24 hours of metrics; rightsizing-check will say so until then.",
  }),
  opencost: (_region: string) => ({
    why: "OpenCost attributes cluster spend to namespaces; k8s-cost-breakdown needs it.",
    steps: [
      ["helm", "repo", "add", "opencost", "https://opencost.github.io/opencost-helm-chart"],
      ["helm", "upgrade", "--install", "opencost", "opencost/opencost", "-n", "opencost", "--create-namespace"],
    ],
    after: "OpenCost needs a Prometheus to read from — check with the user which one. Then expose it (kubectl -n opencost port-forward svc/opencost 9090) and set NAKI_KUBECOST_URL=http://localhost:9090.",
  }),
}

const run = (cmd: string[]) =>
  new Promise<string>((resolve) =>
    execFile(cmd[0]!, cmd.slice(1), { maxBuffer: 256 * 1024 * 1024, timeout: 120_000 }, (error, stdout, stderr) =>
      resolve(error ? `FAILED (${cmd.join(" ")}): ${(stderr || error.message).trim().split("\n")[0]}` : `ok: ${cmd.join(" ")}${stdout.trim() ? `\n${stdout.trim()}` : ""}`),
    ),
  )

export default tool({
  description: `Enable a FinOps data source that is missing: compute-optimizer (AWS rightsizing verdicts) or opencost (per-namespace cost). CHANGES STATE. Without confirm it only prints the exact commands and what each one changes; call it with confirm=true only after the user has agreed to that plan.`,
  args: {
    source: tool.schema.enum(["compute-optimizer", "opencost"]).describe("Which data source to enable."),
    region: tool.schema.string().describe("AWS region for compute-optimizer, e.g. eu-north-1.").optional(),
    confirm: tool.schema.boolean().describe("true to run the commands. Omit to only see the plan.").optional(),
  },
  async execute(args) {
    const region = args.region ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? "us-east-1"
    const plan = PLANS[args.source](region)
    const shown = plan.steps.map((s) => `  $ ${s.join(" ")}`).join("\n")
    if (!args.confirm) return `Plan (nothing was run):\n${shown}\n\nWhy: ${plan.why}\nAfter: ${plan.after}\n\nThis changes ${args.source === "opencost" ? "the cluster" : "the AWS account"}. Ask the user, then call again with confirm=true.`
    const results: string[] = []
    for (const step of plan.steps) {
      const result = await run(step)
      results.push(result)
      if (result.startsWith("FAILED")) break
    }
    return `${results.join("\n")}\n\nAfter: ${plan.after}`
  },
})
