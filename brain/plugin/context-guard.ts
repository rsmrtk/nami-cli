import type { Plugin } from "@nami/plugin"
import { bump, logGuard } from "../tool/_shared/sessions"
import { redact } from "../tool/_shared/store/embed"
import { openStore } from "../tool/_shared/store/incidents"
import { contextVerdict, toolContextVerdict } from "../tool/_shared/kube-context"

// Refuses a cluster command that does not name its kubectl context while the current context looks like production. See tool/_shared/kube-context.ts.
const TOOLS_WITH_CONTEXT = new Set(["k8s-diagnose", "k8s-rightsizing", "discover-infra", "k8s-triage"])

export const ContextGuard: Plugin = async () => ({
  "tool.execute.before": async (input, output) => {
    const args = (output.args ?? {}) as Record<string, unknown>
    const command = String(args.command ?? "")
    const why =
      input.tool === "bash" ? contextVerdict(command)
      : TOOLS_WITH_CONTEXT.has(input.tool) ? toolContextVerdict(args.context)
      : input.tool === "blast-radius" ? (command ? contextVerdict(command) : toolContextVerdict(undefined))
      : undefined
    if (!why) return
    try {
      const db = openStore().db
      bump(db, input.sessionID, "denied", "context")
      logGuard(db, input.sessionID, { kind: "denied", tool: input.tool, label: "kubectl context", detail: redact(command || input.tool).slice(0, 300) })
    } catch {}
    throw new Error(`Blocked: ${why}`)
  },
})
