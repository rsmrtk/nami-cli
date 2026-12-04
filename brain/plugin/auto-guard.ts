import type { Plugin } from "@nami/plugin"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { DENIED_TOOLS, isAuto, readOnlyVerdict, repairOf, repairVerdict, stateDir } from "../tool/_shared/autopilot"
import { bump, logGuard } from "../tool/_shared/sessions"
import { redactSecrets } from "../tool/_shared/store/embed"
import { openStore } from "../tool/_shared/store/incidents"

// On patrol (Mode: One man army) nothing is changed by hand. This runs before EVERY tool of a session that is on patrol: a file tool or a shell
// command that is not a known read does not execute, whatever the model says or the permission settings are. The TUI refuses to start
// a patrol unless it finds the heartbeat below, so a missing plugin means no autonomy, not unguarded autonomy.
const repairs = new Map<string, number>()

export const AutoGuard: Plugin = async () => {
  try {
    mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
    writeFileSync(path.join(stateDir(), "guard.json"), JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { mode: 0o600 })
  } catch {}
  return {
    "tool.execute.before": async (input, output) => {
      if (!isAuto(input.sessionID)) return
      const refuse = (label: string, detail: string, why: string): never => {
        try {
          const db = openStore().db
          bump(db, input.sessionID, "denied", `auto: ${label}`)
          logGuard(db, input.sessionID, { kind: "denied", tool: input.tool, label: `auto: ${label}`, detail: redactSecrets(detail).slice(0, 300) })
        } catch {}
        throw new Error(`Refused on patrol (Mode: One man army changes nothing): ${why}. Do not try another command for the same change (patch, set, edit, apply are all the same refusal): write what you would change as a to-do for a human, with the exact command, what it touches and the way back.`)
      }
      const denied = DENIED_TOOLS[input.tool]
      if (denied) return refuse(input.tool, input.tool, denied)
      if (input.tool === "bash") {
        const command = String(output.args?.command ?? "")
        const verdict = readOnlyVerdict(command)
        if (verdict.ok) return
        // the after-task watch: a repair of what this task changed, in the namespaces it worked in, at most five times
        const repair = repairOf(input.sessionID)
        if (!repair) return refuse("shell", command, verdict.reason)
        const fix = repairVerdict(command, repair.namespaces)
        if (!fix.ok) return refuse("shell", command, `${verdict.reason}; and it is not an allowed repair: ${fix.reason}`)
        const used = (repairs.get(input.sessionID) ?? 0) + 1
        if (used > 5) return refuse("shell", command, "five repairs have been made in this watch: the rest is for a person")
        repairs.set(input.sessionID, used)
        try {
          const db = openStore().db
          logGuard(db, input.sessionID, { kind: "repair", tool: "bash", label: `repair ${used}/5`, detail: redactSecrets(command).slice(0, 300) })
        } catch {}
      }
    },
  }
}
