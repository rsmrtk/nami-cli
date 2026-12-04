import type { Plugin } from "@nami/plugin"
import { isChange } from "../tool/_shared/changes"
import { commandsIn } from "../tool/_shared/kube-context"
import { outcomeNote } from "../tool/_shared/outcome"

// Retry classes, borrowed from the reference project's error model: every failure says what the caller must do before the request can succeed: `same_call` (a transient fault: the unchanged call may succeed),
// `change_first`, `never`, and `unknown_outcome` (the request MAY HAVE TAKEN EFFECT: reconcile the state before deciding to repeat it). The last one is the dangerous one for an agent that changes clusters:
// a `kubectl scale` that timed out on the way back may have scaled, and a blind retry of a rollout undo can undo twice. The shell tool only returns text, so the class is added to it here, by code, whenever
// a command that changes something ends in a way that does not prove it did not.
export const OutcomeGuard: Plugin = async () => ({
  "tool.execute.after": async (input, output) => {
    if (input.tool !== "bash" || typeof output.output !== "string") return
    const command = String((input.args as { command?: string } | undefined)?.command ?? "")
    if (!command || !isChange(command)) return
    const changing = commandsIn(command).filter((c) => isChange(c))
    const note = outcomeNote(output.output, changing.length ? changing : [command])
    if (note) output.output = `${output.output}\n\n${note}`
  },
})

