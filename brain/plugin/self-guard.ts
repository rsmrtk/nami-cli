import type { Plugin } from "@nami/plugin"
import { writesProtected } from "../tool/_shared/protected-paths"
import { bump, logGuard } from "../tool/_shared/sessions"
import { openStore } from "../tool/_shared/store/incidents"
import { redactSecrets } from "../tool/_shared/store/embed"

// The guards cannot be edited by the agents they guard: policy, audit trail, protected contexts, patrol state, the guards' own code and the agent prompts nami loads.
// NAMI_GUARD_EDIT=1 releases it (for working on nami with nami); `doctor` warns while it is set.
export const SelfGuard: Plugin = async () => ({
  "tool.execute.before": async (input, output) => {
    const args = (output.args ?? {}) as Record<string, unknown>
    const what = writesProtected(input.tool, args)
    if (!what) return
    try {
      const db = openStore().db
      bump(db, input.sessionID, "denied", `self: ${what}`)
      logGuard(db, input.sessionID, { kind: "denied", tool: input.tool, label: `self: ${what}`, detail: redactSecrets(String(args.command ?? args.filePath ?? args.path ?? "")).slice(0, 300) })
    } catch {}
    throw new Error(`Blocked: ${what} is what keeps the other guards meaningful, so an agent does not write, move or delete it. Tell the user what you would change and why, and let them edit it.`)
  },
})
