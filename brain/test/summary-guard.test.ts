import { expect, test } from "bun:test"
import { SummaryGuard } from "../plugin/summary-guard"

test("under the model's summary, what the shell really changed is listed by code, reads are not, and secrets are removed", async () => {
  const guard = await SummaryGuard({} as never)
  const after = (command: string, sessionID = "s") => guard["tool.execute.after"]!({ tool: "bash", sessionID, callID: "c", args: { command } } as never, { title: "", metadata: {}, output: "" } as never)
  await after("kubectl get pods -n demo")
  await after("kubectl apply -f demo/workloads.yaml -n demo")
  await after("kubectl delete pod crash-loop -n demo --token=abcd1234efgh")
  const summary = { text: "**Problems found**\n- x\n\n**What was done**\n- fixed it\n\n**Why it happened**\n- y" }
  await guard["experimental.text.complete"]!({ sessionID: "s", messageID: "m", partID: "p" }, summary)
  expect(summary.text).toContain("Commands that changed something, recorded by code (2)")
  expect(summary.text).toContain("kubectl apply -f demo/workloads.yaml -n demo")
  expect(summary.text).not.toContain("kubectl get pods")
  expect(summary.text).not.toContain("abcd1234efgh")
  const chatter = { text: "Sure, I can do that." }
  await guard["experimental.text.complete"]!({ sessionID: "s", messageID: "m", partID: "p" }, chatter)
  expect(chatter.text).toBe("Sure, I can do that.")
  const other = { text: "**What was done**\n- nothing" }
  await guard["experimental.text.complete"]!({ sessionID: "other", messageID: "m", partID: "p" }, other)
  expect(other.text).toBe("**What was done**\n- nothing")
})
