import type { Plugin } from "@nami/plugin"

// The words the TUI router knows are a short list; people write tasks in their own words. When a message is still with Chat after that, one short question to a
// hidden agent (`router`) decides which specialist it belongs to, and the message is sent to that agent. Any failure, a slow answer or an unknown word leaves it with Chat:
// routing may only ever help, never block a message.
const NAMES = ["Cloud God", "SRE", "finops", "MLOps", "DevOps"]
const MIN_LENGTH = 80
// The message waits for this answer, and the main model needs 4-7 s for it (measured in the log: that is its own time to a first word, not overhead).
// A small local model answers in under a second but routed the two prompts that matter wrongly (a cost question to Chat, a model-serving one to "SLO"), and a
// wrong route is worse than none. So: the main model, ONE question per session (the first long message that the TUI's words did not place; after that the
// agent stays), and a toast at once so the wait is visible, not a frozen screen.
const TIMEOUT_MS = 10_000

/** The specialist a router answer names, or undefined for Chat, an empty answer or an answer that names none. */
function parseRoute(answer: string): string | undefined {
  const text = answer.trim().toLowerCase()
  if (!text) return undefined
  return NAMES.find((name) => text.startsWith(name.toLowerCase())) ?? NAMES.find((name) => new RegExp(`\\b${name.toLowerCase()}\\b`).test(text) && !/\bchat\b/.test(text))
}

type Reply = { data?: { parts?: { type: string; text?: string }[] } }
const unwrap = <T,>(value: unknown) => ((value as { data?: T } | undefined)?.data ?? value) as T

export const AgentRouter: Plugin = async ({ client }) => {
  const asked = new Set<string>()
  const toast = (message: string, variant: "info" | "success") =>
    void Promise.resolve((client as unknown as { tui?: { showToast(args: unknown): Promise<unknown> } }).tui?.showToast({ body: { message, variant, duration: 3000 } })).catch(() => {})
  return {
  "chat.message": async (input, output) => {
    if (process.env.NAMI_MODEL_ROUTING === "0") return
    if ((output.message.agent ?? input.agent) !== "Chat") return
    if (output.parts.some((part) => part.type === "agent" || part.type === "subtask")) return
    const task = output.parts.flatMap((part) => (part.type === "text" && !part.synthetic ? [part.text] : [])).join("\n").trim()
    if (task.length < MIN_LENGTH || task.startsWith("/")) return
    const model = input.model ?? output.message.model
    if (!model || asked.has(input.sessionID)) return
    asked.add(input.sessionID)
    if (asked.size > 200) asked.delete(asked.values().next().value!)
    toast("Choosing the agent for this task…", "info")

    const api = client as unknown as {
      session: {
        create(args: unknown): Promise<unknown>
        prompt(args: unknown): Promise<unknown>
        delete(args: unknown): Promise<unknown>
      }
    }
    let child: string | undefined
    try {
      const created = unwrap<{ id?: string }>(await api.session.create({ body: { parentID: input.sessionID, title: "[router]" } }))
      child = created?.id
      if (!child) return
      const asked = api.session.prompt({
        path: { id: child },
        body: { agent: "router", model, tools: {}, parts: [{ type: "text", text: task.slice(0, 4000) }] },
      })
      const reply = await Promise.race([asked, new Promise<undefined>((resolve) => setTimeout(resolve, TIMEOUT_MS, undefined))])
      if (!reply) return
      const answer = (unwrap<Reply["data"]>(reply)?.parts ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join(" ")
      const pick = parseRoute(answer)
      if (pick) {
        output.message.agent = pick
        toast(`Chat → ${pick === "finops" ? "FinOps" : pick}`, "success")
      }
    } catch {
      // a router that fails leaves the message where it was
    } finally {
      if (child) void Promise.resolve(api.session.delete({ path: { id: child } })).catch(() => {})
    }
  },
}
}
