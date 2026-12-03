import type { Plugin } from "@nami/plugin"
import { readOnlyVerdict } from "../tool/_shared/autopilot"
import { redactSecrets } from "../tool/_shared/store/embed"

// Every task ends with a summary the model writes (Problems found / What was done / Why it happened / What is left). A model can describe its
// own work wrongly, so under the "What was done" part this adds what the shell really ran that was not a read, taken from the tool record by
// code. If the two disagree, the reader sees it.
const changes = new Map<string, string[]>()

export const SummaryGuard: Plugin = async () => ({
  "tool.execute.after": async (input) => {
    if (input.tool !== "bash") return
    const command = String((input.args as { command?: string } | undefined)?.command ?? "")
    if (!command || readOnlyVerdict(command).ok) return
    const list = changes.get(input.sessionID) ?? []
    list.push(redactSecrets(command).replace(/\s+/g, " ").slice(0, 160))
    changes.set(input.sessionID, list.slice(-30))
    if (changes.size > 100) changes.delete(changes.keys().next().value!)
  },
  "experimental.text.complete": async (input, output) => {
    if (!/what was done|що зроблено/i.test(output.text)) return
    const list = changes.get(input.sessionID)
    if (!list?.length) return
    output.text += `\n\n---\nCommands that changed something, recorded by code (${list.length}):\n${list.map((c) => `- ${c}`).join("\n")}`
    changes.delete(input.sessionID)
  },
})
