import type { Plugin } from "@nami/plugin"

// Handing a shift over is the one request that always crosses disciplines, and the one where doing it all alone is the failure: Cloud God and Chat have been told to split it and call
// `task` per specialist, and a model that ignores the prose (it has, twice) gets no second chance from a prompt. So it is made a rule of the session: after a handover message, the agent
// may make a few preparatory calls (memory, a skill, a look at the context), and then every further tool except `task` is refused until it has handed work to a specialist. It cannot
// deadlock: the refusal names the way out, and `task` is always allowed. Other messages, and the specialists' own sessions (their agent is not Cloud God or Chat), are never touched.
const HANDOVER = /зміну на ніч|нічн\w+\s+змін|передаю(?:\s+тобі)?\s+змін|до ранку|night shift|overnight|hand(?:ing)?\s+over\s+the\s+shift/i
const AGENTS = new Set(["cloud god", "chat"])
const FREE_CALLS = 3
const NEUTRAL = new Set(["task", "brain", "skill", "todowrite", "question"])

type State = { used: number }
const pending = new Map<string, State>()

export const DelegationGuard: Plugin = async () => ({
  "chat.message": async (input, output) => {
    const agent = String((output.message as { agent?: string } | undefined)?.agent ?? input.agent ?? "").toLowerCase()
    const text = output.parts.flatMap((part) => (part.type === "text" && !part.synthetic ? [part.text] : [])).join("\n")
    if (process.env.NAMI_FORCE_DELEGATION === "0" || !AGENTS.has(agent) || !HANDOVER.test(text)) pending.delete(input.sessionID)
    else pending.set(input.sessionID, { used: 0 })
    if (pending.size > 100) pending.delete(pending.keys().next().value!)
  },
  "tool.execute.before": async (input) => {
    const state = pending.get(input.sessionID)
    if (!state) return
    if (input.tool === "task") return void pending.delete(input.sessionID)
    if (NEUTRAL.has(input.tool)) return
    state.used++
    if (state.used <= FREE_CALLS) return
    throw new Error(
      "Blocked: this is a shift handover, which crosses disciplines, and you have made " +
        `${FREE_CALLS} calls without handing any part to a specialist. Call \`task\` now, one per part, in the same turn: SRE (what is broken and why), finops (what is wasted and what is safe to cut), ` +
        "DevOps (what can be rolled back), MLOps if a model is served. Give each the user's words, the namespace and cluster (with --context), and that it changes nothing and returns evidence plus " +
        "what it could not check. Then join their answers and make the one safe change yourself.",
    )
  },
})
