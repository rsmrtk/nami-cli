import type { Plugin } from "@nami/plugin"
import { commandsIn } from "../tool/_shared/kube-context"
import { lookedAt, undone } from "../tool/_shared/rollout"

// A `rollout undo` is only worth making to a revision that was healthy, and the agent can only know that by looking at the revisions. A real run was told to roll llm-serving back and did,
// although every revision shared the fault (a readiness check on a file nothing creates), so the undo cured nothing and added a revision. The prose rule was in the prompt and in the
// knowledge base and was not followed, so it is also a gate: an undo of a workload is refused until this session has read that workload's rollout history or its ReplicaSets. The gate
// does not judge the result; it makes sure the agent has the revisions in front of it before it decides, which costs one read.
//
// It reads the command the way a shell would (quotes, `bash -c`, $( ), a path to kubectl, flags before or after the resource): the first version matched `rollout undo <name>` literally, and
// `rollout undo -n demo deployment/x` went straight through.
const looked = new Map<string, Set<string>>()

export const UndoGuard: Plugin = async () => ({
  "tool.execute.before": async (input, output) => {
    if (input.tool !== "bash") return
    const command = String((output.args as { command?: string } | undefined)?.command ?? "")
    const seen = looked.get(input.sessionID) ?? new Set<string>()
    looked.set(input.sessionID, seen)
    if (looked.size > 100) looked.delete(looked.keys().next().value!)
    const wanted: string[] = []
    // in order: what a line reads before it undoes counts (`rollout history deploy/x && rollout undo deploy/x` looks first)
    for (const statement of commandsIn(command)) {
      for (const name of lookedAt(statement)) seen.add(name)
      wanted.push(...undone(statement))
    }
    if (process.env.NAMI_UNDO_WITHOUT_LOOKING === "1") return
    // the name must match exactly: looking at the history of `web` is not looking at the history of `web-ok` (the first version matched on a prefix, which a mutation run showed no test noticed)
    const missing = wanted.find((name) => !seen.has("*") && !seen.has(name))
    if (missing)
      throw new Error(
        `Blocked: you are about to roll ${missing} back and have not looked at its revisions in this session. Read \`kubectl rollout history deployment/${missing} --revision=<N>\` for the current revision and for the one you would return to ` +
          `(or \`get rs\`), and compare the parts that are broken (probe, volumes, command, image). If the broken part is the same in every revision, an undo cures nothing: do not make it, say so, and describe the real fix. If the target revision is healthy, run the undo again.`,
      )
  },
})
