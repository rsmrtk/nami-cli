import { tool } from "@nami/plugin"
import { kubectlJson, useKubectlContext, CONTEXT_ARG_HELP } from "./_shared/kubectl-json"
import { analyze, render } from "./_shared/triage"

// One read, one answer to "what is wrong in this namespace": see _shared/triage.ts.
export default tool({
  description: `Sweep one namespace in a single call and list everything unhealthy, grouped under the workload that owns it, with the evidence field each finding came from: pods that cannot start or keep restarting (image pull, config or secret missing, OOM kill, probes), deployments with a stuck rollout (the new and the serving revision side by side), claims that stay Pending, CronJobs whose jobs keep failing, services with no endpoints, exhausted quotas and the Warning events nothing else explains. It judges by status, never by a workload's name, and says what it did NOT look at (logs, live usage, nodes, other namespaces). Use it FIRST for "what is wrong in <namespace>", a shift handover or a cost question: it replaces the 15-25 listing and describing calls that otherwise come before any reasoning. Then read the details of what it found (k8s-diagnose, logs) before naming a cause.`,
  args: {
    namespace: tool.schema.string().describe("The namespace to sweep."),
    context: tool.schema.string().describe(CONTEXT_ARG_HELP).optional(),
  },
  async execute(args, ctx) {
    await ctx.ask({ permission: "k8s_diagnose", patterns: [`triage/${args.namespace}`], always: ["*"], metadata: { namespace: args.namespace, context: args.context } })
    useKubectlContext(args.context)
    const resources = "pods,deployments,replicasets,statefulsets,daemonsets,jobs,cronjobs,persistentvolumeclaims,services,endpoints,resourcequotas,horizontalpodautoscalers,poddisruptionbudgets,ingresses,events"
    const { data, error } = await kubectlJson(["get", resources, "-n", args.namespace])
    if (!data) return { title: `triage ${args.namespace}`, output: `Could not read namespace ${args.namespace}: ${error || "no answer"}. Say that; do not describe the namespace from memory.` }
    const triage = analyze(data)
    return {
      title: `triage ${args.namespace}`,
      output: render(triage, `namespace ${args.namespace}${args.context ? ` (context ${args.context})` : ""}`),
      metadata: { namespace: args.namespace, context: args.context ?? "", problems: triage.findings.filter((f) => f.severity !== "info").length },
    }
  },
})
