import { expect, test } from "bun:test"
import { AgentRouter } from "../plugin/agent-router"

const long = "Я передаю тобі зміну на ніч. Розбери, що зламано, скільки це коштує, і відкоти те, що можна без ризику."
const model = { providerID: "p", modelID: "m" }
const modelsUsed: ({ providerID: string; modelID: string } | undefined)[] = []

function fake(answer: string | Error, calls: string[] = []) {
  return {
    session: {
      create: async () => (calls.push("create"), { data: { id: "child" } }),
      prompt: async (args: { body: { agent: string; model?: { providerID: string; modelID: string } } }) => {
        calls.push(`prompt:${args.body.agent}`)
        modelsUsed.push(args.body.model)
        if (answer instanceof Error) throw answer
        return { data: { parts: [{ type: "text", text: answer }] } }
      },
      delete: async () => void calls.push("delete"),
    },
  }
}

async function route(answer: string | Error, opts: { agent?: string; text?: string; parts?: unknown[] } = {}) {
  const calls: string[] = []
  const hooks = await AgentRouter({ client: fake(answer, calls) } as never)
  const message = { agent: opts.agent ?? "Chat", model } as never
  const parts = (opts.parts ?? [{ type: "text", text: opts.text ?? long }]) as never
  await hooks["chat.message"]!({ sessionID: "s", agent: opts.agent ?? "Chat", model } as never, { message, parts } as never)
  return { agent: (message as { agent: string }).agent, calls }
}

test("the answer is read as a specialist name, whatever the case or the text around it", async () => {
  for (const [answer, agent] of [["Cloud God", "Cloud God"], [" finops.\n", "finops"], ["DevOps - because of the rollback", "DevOps"], ["Chat", "Chat"], ["I think this is a job for SRE, not Chat", "Chat"]] as const)
    expect((await route(answer)).agent).toBe(agent)
})

test("a long task still with Chat is sent to the specialist the router names, and the helper session is removed", async () => {
  const got = await route("Cloud God")
  expect(got.agent).toBe("Cloud God")
  expect(got.calls).toEqual(["create", "prompt:router", "delete"])
})

test("nothing is asked for a short message, a slash command, a specialist already chosen, or an explicit agent mention", async () => {
  expect((await route("DevOps", { text: "привіт, що це?" })).calls).toEqual([])
  expect((await route("DevOps", { text: "/" + "x".repeat(120) })).calls).toEqual([])
  expect((await route("DevOps", { agent: "SRE" })).calls).toEqual([])
  expect((await route("DevOps", { parts: [{ type: "text", text: long }, { type: "agent", name: "SRE" }] })).calls).toEqual([])
})

test("a router that answers Chat, nonsense or fails leaves the message with Chat", async () => {
  expect((await route("Chat")).agent).toBe("Chat")
  expect((await route("не знаю")).agent).toBe("Chat")
  const failed = await route(new Error("model down"))
  expect(failed.agent).toBe("Chat")
  expect(failed.calls).toEqual(["create", "prompt:router", "delete"])
})

test("NAMI_MODEL_ROUTING=0 turns it off", async () => {
  process.env.NAMI_MODEL_ROUTING = "0"
  try {
    expect((await route("SRE")).calls).toEqual([])
  } finally {
    delete process.env.NAMI_MODEL_ROUTING
  }
})

test("one question per session: a second long message in the same session is not asked again", async () => {
  const calls: string[] = []
  const hooks = await AgentRouter({ client: fake("Chat", calls) } as never)
  const send = () => hooks["chat.message"]!({ sessionID: "once", agent: "Chat", model } as never, { message: { agent: "Chat", model } as never, parts: [{ type: "text", text: long }] } as never)
  await send()
  await send()
  expect(calls).toEqual(["create", "prompt:router", "delete"])
})

test("the main model is asked, a toast announces the wait and the result", async () => {
  modelsUsed.length = 0
  const toasts: string[] = []
  const client = { ...fake("finops", []), tui: { showToast: async (args: { body: { message: string } }) => void toasts.push(args.body.message) } }
  const hooks = await AgentRouter({ client } as never)
  const message = { agent: "Chat", model } as never
  await hooks["chat.message"]!({ sessionID: "t", agent: "Chat", model } as never, { message, parts: [{ type: "text", text: long }] } as never)
  expect(modelsUsed).toEqual([model])
  expect(toasts).toEqual(["Choosing the agent for this task…", "Chat → FinOps"])
})
