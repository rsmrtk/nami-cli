import { expect, test } from "bun:test"
import { DelegationGuard } from "../plugin/delegation-guard"

const handover = "Передаю зміну на ніч: namespace demo, кластер kind-hm-demo. Що там зламано і скільки марнується?"

async function session(agent: string, text: string) {
  const guard = await DelegationGuard({} as never)
  const id = `s-${Math.random()}`
  await guard["chat.message"]!({ sessionID: id, agent } as never, { message: { agent }, parts: [{ type: "text", text }] } as never)
  const call = (tool: string) => guard["tool.execute.before"]!({ tool, sessionID: id, callID: "c" } as never, { args: {} } as never)
  return { call, guard, id }
}

test("after a handover, a few calls are free and then everything but task is refused", async () => {
  const s = await session("Cloud God", handover)
  await s.call("brain")
  await s.call("bash")
  await s.call("bash")
  await s.call("read")
  await expect(s.call("bash")).rejects.toThrow(/Call `task` now/)
  await expect(s.call("k8s-diagnose")).rejects.toThrow(/Blocked/)
  await s.call("brain") // neutral tools never count and never block
})

test("task is always allowed and ends the rule: the work that follows is free", async () => {
  const s = await session("Cloud God", handover)
  for (let i = 0; i < 3; i++) await s.call("bash")
  await expect(s.call("bash")).rejects.toThrow()
  await s.call("task")
  for (let i = 0; i < 10; i++) await s.call("bash")
})

test("only a handover, only Cloud God or Chat, and only when switched on", async () => {
  for (const [agent, text] of [["Cloud God", "скільки зараз коштує цей namespace, і чи можна це зменшити?"], ["SRE", handover], ["finops", handover]] as const) {
    const s = await session(agent, text)
    for (let i = 0; i < 8; i++) await s.call("bash")
  }
  process.env.NAMI_FORCE_DELEGATION = "0"
  try {
    const s = await session("Cloud God", handover)
    for (let i = 0; i < 8; i++) await s.call("bash")
  } finally {
    delete process.env.NAMI_FORCE_DELEGATION
  }
})

test("the next message that is not a handover lifts the rule, a new handover starts it again", async () => {
  const s = await session("Chat", handover)
  for (let i = 0; i < 3; i++) await s.call("bash")
  await s.guard["chat.message"]!({ sessionID: s.id, agent: "Chat" } as never, { message: { agent: "Chat" }, parts: [{ type: "text", text: "дякую, а що таке rollout?" }] } as never)
  for (let i = 0; i < 6; i++) await s.call("bash")
  await s.guard["chat.message"]!({ sessionID: s.id, agent: "Chat" } as never, { message: { agent: "Chat" }, parts: [{ type: "text", text: handover }] } as never)
  for (let i = 0; i < 3; i++) await s.call("bash")
  await expect(s.call("bash")).rejects.toThrow()
})
