import { expect, test } from "bun:test"
import { OutcomeGuard } from "../plugin/outcome-guard"

async function after(command: string, text: string, tool = "bash") {
  const guard = await OutcomeGuard({} as never)
  const output = { title: "", metadata: {}, output: text }
  await guard["tool.execute.after"]!({ tool, sessionID: "s", callID: "c", args: { command } } as never, output as never)
  return output.output
}

test("a changing command that timed out gets the note, a read that timed out does not, a clean change does not", async () => {
  const timed = "Error from server (Timeout): the server was unable to return a response"
  expect(await after("kubectl --context k -n demo rollout undo deploy/x", timed)).toContain("OUTCOME UNKNOWN")
  expect(await after("kubectl --context k -n demo get pods", timed)).toBe(timed)
  expect(await after("kubectl --context k -n demo scale deploy/x --replicas=0", "deployment.apps/x scaled")).toBe("deployment.apps/x scaled")
  expect(await after("kubectl --context k delete pod x", 'Error from server (NotFound): pods "x" not found')).not.toContain("OUTCOME UNKNOWN")
  expect(await after("kubectl scale deploy/x --replicas=0", timed, "read")).toBe(timed) // another tool
})
