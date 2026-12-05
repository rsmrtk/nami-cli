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

test("an agent that hands work on says to whom, and Chat or Cloud God that handed nothing says so", async () => {
  const handed = await run("h1", [["bash", { command: "kubectl get pods" }], ["task", { subagent_type: "finops" }], ["task", { subagent_type: "SRE" }], ["task", { subagent_type: "finops" }]])
  expect(handed).toContain("· no changes · handed to FinOps, SRE")
  const guard = await SummaryGuard({} as never)
  await guard["chat.message"]!({ sessionID: "h2", agent: "Cloud God" } as never, { message: {}, parts: [] } as never)
  await guard["tool.execute.after"]!({ tool: "bash", sessionID: "h2", callID: "c", args: { command: "kubectl get pods" } } as never, { title: "", metadata: {}, output: "" } as never)
  const alone = { ...done }
  await guard["experimental.text.complete"]!({ sessionID: "h2", messageID: "m", partID: "p" }, alone)
  expect(alone.text).toContain("no changes · no specialist called")
  expect(await run("h3", [["bash", { command: "kubectl get pods" }]])).not.toContain("specialist")
})

test("a specialist's calls and changes count for the agent that handed the work on", async () => {
  const guard = await SummaryGuard({} as never)
  const after = (sessionID: string, tool: string, args: Record<string, unknown>, metadata: Record<string, unknown> = {}) =>
    guard["tool.execute.after"]!({ tool, sessionID, callID: "c", args } as never, { title: "", metadata, output: "" } as never)
  // the specialist works in its own session and closes it with its own summary
  await after("child", "bash", { command: "kubectl get pods" })
  await after("child", "bash", { command: "kubectl -n demo rollout undo deployment/x" })
  await after("child", "brain", { action: "note" })
  await guard["experimental.text.complete"]!({ sessionID: "child", messageID: "m", partID: "p" }, { ...done })
  // the parent's task call returns, carrying the child's session id
  await after("parent", "task", { subagent_type: "DevOps" }, { sessionId: "child" })
  await after("parent", "bash", { command: "kubectl get deploy" })
  const summary = { ...done }
  await guard["experimental.text.complete"]!({ sessionID: "parent", messageID: "m", partID: "p" }, summary)
  expect(summary.text).toContain("2 tool calls · 1 reads · 0 brain records · 1 change · handed to DevOps (3 calls of their own)")
  expect(summary.text).toContain("- [DevOps] kubectl -n demo rollout undo deployment/x")
})

test("the Ukrainian heading in either spelling gets the line", async () => {
  for (const heading of ["Що зроблено", "Що було зроблено", "що було зроблено"]) {
    const guard = await SummaryGuard({} as never)
    await guard["tool.execute.after"]!({ tool: "bash", sessionID: `h-${heading}`, callID: "c", args: { command: "kubectl get pods" } } as never, { title: "", metadata: {}, output: "" } as never)
    const out = { text: `Знайдено проблеми\n- x\n\n${heading}\n- y` }
    await guard["experimental.text.complete"]!({ sessionID: `h-${heading}`, messageID: "m", partID: "p" }, out)
    expect(out.text).toContain("Recorded by code:")
  }
})

test("saving a read's output to the scratch space is not a change, writing into the project is", async () => {
  const scratch = await run("scratch", [
    ["bash", { command: "kubectl --context k get rs x -o jsonpath='{.spec}' > /var/folders/zz/T/rs.json" }],
    ["bash", { command: "kubectl get pods -o yaml >> /tmp/pods.yaml; ls > $TMPDIR/ls.txt" }],
    ["bash", { command: "kubectl get pods > /private/tmp/claude-501/x/out.txt" }],
  ])
  expect(scratch).toContain("no changes")
  expect(await run("project", [["bash", { command: "kubectl get pods > notes/pods.txt" }]])).toContain("1 change")
  expect(await run("home", [["bash", { command: "kubectl get pods > ~/pods.txt" }]])).toContain("1 change")
})

test("a > inside quotes is text, a redirect outside quotes is a change, and a command inside quotes still counts", async () => {
  expect(await run("q1", [["bash", { command: "env | grep -iE 'naki|prometheus' | sed 's/=.*token.*/=<redacted>/'" }]])).toContain("no changes")
  expect(await run("q2", [["bash", { command: "echo \"a > b\"" }]])).toContain("no changes")
  expect(await run("q3", [["bash", { command: "kubectl get pods > pods.txt" }]])).toContain("1 change")
  expect(await run("q4", [["bash", { command: "sh -c 'kubectl delete pod x'" }]])).toContain("1 change")
})

// found by reading the counter: these were all "reads" or invisible, so the line said "no changes" over a run that had changed things
test("a cloud deletion, a call inside a pod, a file tool and a mutating HTTP call are changes in the line under the report", async () => {
  const text = await run("c-changes", [
    ["bash", { command: "aws ec2 terminate-instances --instance-ids i-1" }],
    ["bash", { command: "kubectl exec web-1 -- kill 1" }],
    ["bash", { command: "curl -X DELETE https://api.example/items/1" }],
    ["write", { filePath: "/work/deploy.yaml" }],
    ["edit", { filePath: "/work/values.yaml" }],
    ["bash", { command: "kubectl get pods" }],
  ])
  expect(text).toContain("5 changes")
  expect(text).toContain("- write /work/deploy.yaml")
  expect(text).not.toContain("no changes")
})
test("a script is not called a read and not called a change: it is said to be a script", async () => {
  const text = await run("c-opaque", [["bash", { command: "bash ./fix.sh" }], ["bash", { command: "kubectl get pods" }]])
  expect(text).toContain("no changes · 1 ran a script or interpreter")
  expect(text).toContain("1 reads")
})
