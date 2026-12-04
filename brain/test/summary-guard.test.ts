import { expect, test } from "bun:test"
import { SummaryGuard } from "../plugin/summary-guard"

const done = { text: "**Problems found**\n- x\n\n**What was done**\n- fixed it\n\n**Why it happened**\n- y" }
const run = async (sessionID: string, calls: [string, Record<string, unknown>][]) => {
  const guard = await SummaryGuard({} as never)
  for (const [tool, args] of calls) await guard["tool.execute.after"]!({ tool, sessionID, callID: "c", args } as never, { title: "", metadata: {}, output: "" } as never)
  const summary = { ...done }
  await guard["experimental.text.complete"]!({ sessionID, messageID: "m", partID: "p" }, summary)
  return summary.text
}

test("reads are counted, never listed: a compound kubectl get is a read", async () => {
  const text = await run("a", [
    ["bash", { command: "kubectl get pods -n demo; kubectl rollout history deployment/x -n demo | awk '{print $1}'" }],
    ["bash", { command: "docker exec hm-demo-worker crictl stats" }],
    ["brain", { action: "note" }],
    ["skill", { name: "brainstorming" }],
  ])
  expect(text).toContain("Recorded by code: 4 tool calls · 2 reads · 1 brain records · no changes")
  expect(text).not.toContain("kubectl get")
})

test("what really changes something is listed, and secrets are removed", async () => {
  const text = await run("b", [
    ["bash", { command: "kubectl get pods -n demo" }],
    ["bash", { command: "kubectl -n demo rollout undo deployment/release-web --to-revision=7" }],
    ["bash", { command: "kubectl delete pod crash-loop -n demo --token=abcd1234efgh" }],
  ])
  expect(text).toContain("2 changes")
  expect(text).toContain("rollout undo deployment/release-web")
  expect(text).not.toContain("abcd1234efgh")
})

test("only a summary gets the line, and only in its own session", async () => {
  const guard = await SummaryGuard({} as never)
  await guard["tool.execute.after"]!({ tool: "bash", sessionID: "c", callID: "c", args: { command: "kubectl apply -f x.yaml" } } as never, { title: "", metadata: {}, output: "" } as never)
  const chatter = { text: "Sure, I can do that." }
  await guard["experimental.text.complete"]!({ sessionID: "c", messageID: "m", partID: "p" }, chatter)
  expect(chatter.text).toBe("Sure, I can do that.")
  const other = { text: "**What was done**\n- nothing" }
  await guard["experimental.text.complete"]!({ sessionID: "other", messageID: "m", partID: "p" }, other)
  expect(other.text).toBe("**What was done**\n- nothing")
})

test("a copy of the line written by the model itself is removed: only the counted one stays", async () => {
  const guard = await SummaryGuard({} as never)
  await guard["tool.execute.after"]!({ tool: "bash", sessionID: "m", callID: "c", args: { command: "kubectl get pods" } } as never, { title: "", metadata: {}, output: "" } as never)
  const summary = { text: "**What was done**\n- x\nRecorded by code: 22 tool calls · 9 reads · 6 brain records\n- kubectl describe node" }
  await guard["experimental.text.complete"]!({ sessionID: "m", messageID: "m", partID: "p" }, summary)
  expect(summary.text.match(/Recorded by code/g)?.length).toBe(1)
  expect(summary.text).toContain("1 tool calls · 1 reads · 0 brain records · no changes")
  expect(summary.text).not.toContain("22 tool calls")
})

test("the line says which agent answered, from the person's last message", async () => {
  const guard = await SummaryGuard({} as never)
  await guard["chat.message"]!({ sessionID: "w", agent: "finops" } as never, { message: {}, parts: [] } as never)
  await guard["tool.execute.after"]!({ tool: "bash", sessionID: "w", callID: "c", args: { command: "kubectl get pods" } } as never, { title: "", metadata: {}, output: "" } as never)
  const summary = { text: "**What was done**\n- x" }
  await guard["experimental.text.complete"]!({ sessionID: "w", messageID: "m", partID: "p" }, summary)
  expect(summary.text).toContain("Recorded by code: FinOps · 1 tool calls")
})

test("a redirect to /dev/null or &1 writes nothing, a redirect into a file does", async () => {
  const text = await run("devnull", [
    ["bash", { command: "ls /x 2>/dev/null; kubectl get pods -n demo 2>&1 | head" }],
    ["bash", { command: "docker port a 2> /dev/null || true" }],
  ])
  expect(text).toContain("no changes")
  expect(await run("file", [["bash", { command: "kubectl get pod p -o yaml > p.yaml" }]])).toContain("1 change")
})
