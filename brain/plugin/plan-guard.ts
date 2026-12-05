import type { Plugin } from "@nami/plugin"
import { consume, unapproved } from "../tool/_shared/plans"
import { bump, logGuard } from "../tool/_shared/sessions"
import { openStore } from "../tool/_shared/store/incidents"
import { redactSecrets } from "../tool/_shared/store/embed"

// With NAMI_REQUIRE_PLAN=1 a shell command that changes something runs only if a person approved a plan that contains exactly that command (see tool/_shared/plans.ts).
// Off by default: the evals and everyday use make single changes without a plan, and a guard that blocks all of them would be switched off by the first person it annoyed.
export const PlanGuard: Plugin = async (ctx) => ({
  "tool.execute.before": async (input, output) => {
    if (process.env.NAMI_REQUIRE_PLAN !== "1" || input.tool !== "bash") return
    const command = String(output.args?.command ?? "")
    const missing = unapproved(ctx.directory, command)
    if (!missing.length) return consume(ctx.directory, command)
    try {
      const db = openStore().db
      bump(db, input.sessionID, "denied", "plan")
      logGuard(db, input.sessionID, { kind: "denied", tool: "bash", label: "no approved plan", detail: redactSecrets(missing.join(" ; ")).slice(0, 300) })
    } catch {}
    throw new Error(`Blocked: this project requires an approved plan for a change, and none covers: ${redactSecrets(missing.join(" ; ")).slice(0, 300)}. Use the change-plan tool (action=propose) with the exact commands, what they touch and the way back, then tell the person to approve it. Do not look for another way to run it.`)
  },
})
