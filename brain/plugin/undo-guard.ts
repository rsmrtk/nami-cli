import type { Plugin } from "@nami/plugin"

// A `rollout undo` is only worth making to a revision that was healthy, and the agent can only know that by looking at the revisions. A real run was told to roll llm-serving back and did,
// although every revision shared the fault (a readiness check on a file nothing creates), so the undo cured nothing and added a revision. The prose rule was in the prompt and in the
// knowledge base and was not followed, so it is also a gate: an undo of a deployment is refused until this session has read that deployment's rollout history or its ReplicaSets. The gate
// does not judge the result; it makes sure the agent has the revisions in front of it before it decides, which costs one read.
const UNDO = /\brollout\s+undo\s+(?:(?:deploy|deployment|deployments\.apps)[/\s]+)?([A-Za-z0-9][A-Za-z0-9._-]*)/
const HISTORY = /\brollout\s+history\s+(?:(?:deploy|deployment|deployments\.apps)[/\s]+)?([A-Za-z0-9][A-Za-z0-9._-]*)/g
// a listing of ReplicaSets shows the revisions of every deployment it selects: it counts for all of them
const REPLICASETS = /\b(?:get|describe)\s+(?:rs|replicasets?)\b/
const looked = new Map<string, Set<string>>()

const names = (command: string) => [...[...command.matchAll(HISTORY)].map((m) => m[1]!), ...(REPLICASETS.test(command) ? ["*"] : [])]
const undone = (command: string) => command.split(/\s*(?:\|\||&&|;|\|)\s*/).flatMap((segment) => (/\bkubectl\b/.test(segment) ? [UNDO.exec(segment)?.[1]] : [])).filter((x): x is string => !!x)

export const UndoGuard: Plugin = async () => ({
  "tool.execute.before": async (input, output) => {
    if (input.tool !== "bash") return
    const command = String((output.args as { command?: string } | undefined)?.command ?? "")
    const seen = looked.get(input.sessionID) ?? new Set<string>()
    // what this very command reads counts too (`rollout history deploy/x --revision=2 && rollout undo deploy/x` in one line is looking first)
    for (const name of names(command.split(/rollout\s+undo/)[0] ?? "")) seen.add(name)
    looked.set(input.sessionID, seen)
    if (looked.size > 100) looked.delete(looked.keys().next().value!)
    if (process.env.NAMI_UNDO_WITHOUT_LOOKING === "1") return
    const missing = undone(command).find((name) => !seen.has("*") && ![...seen].some((s) => s === name || name.startsWith(s) || s.startsWith(name)))
    if (missing)
      throw new Error(
        `Blocked: you are about to roll ${missing} back and have not looked at its revisions in this session. Read \`kubectl rollout history deployment/${missing} --revision=<N>\` for the current revision and for the one you would return to ` +
          `(or \`get rs\`), and compare the parts that are broken (probe, volumes, command, image). If the broken part is the same in every revision, an undo cures nothing: do not make it, say so, and describe the real fix. If the target revision is healthy, run the undo again.`,
      )
  },
})
