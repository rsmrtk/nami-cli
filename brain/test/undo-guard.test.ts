import { expect, test } from "bun:test"
import { UndoGuard } from "../plugin/undo-guard"

async function run(session: string, commands: string[]) {
  const guard = await UndoGuard({} as never)
  const out: (string | undefined)[] = []
  for (const command of commands) {
    try {
      await guard["tool.execute.before"]!({ tool: "bash", sessionID: session, callID: "c" } as never, { args: { command } } as never)
      out.push(undefined)
    } catch (error) {
      out.push((error as Error).message)
    }
  }
  return out
}

test("an undo is refused until the revisions of that deployment were read in this session", async () => {
  const [first, history, second] = await run("a", ["kubectl --context k -n demo rollout undo deployment/llm-serving", "kubectl -n demo rollout history deployment/llm-serving --revision=2", "kubectl --context k -n demo rollout undo deployment/llm-serving --to-revision=1"])
  expect(first).toContain("have not looked at its revisions")
  expect(history).toBeUndefined()
  expect(second).toBeUndefined()
})

test("reading the ReplicaSets counts, one line that looks first counts, another deployment's history does not", async () => {
  expect((await run("b", ["kubectl get rs -n demo -l app=x", "kubectl rollout undo deploy/x"]))[1]).toBeUndefined()
  expect((await run("c", ["kubectl rollout history deploy/x --revision=3 && kubectl rollout undo deploy/x"]))[0]).toBeUndefined()
  expect((await run("d", ["kubectl rollout history deploy/other", "kubectl rollout undo deploy/x"]))[1]).toContain("Blocked")
})

test("sessions are separate, the escape hatch exists, and only an undo is gated", async () => {
  await run("e", ["kubectl rollout history deploy/x"])
  expect((await run("f", ["kubectl rollout undo deploy/x"]))[0]).toContain("Blocked")
  expect((await run("g", ["kubectl get pods", "echo rollout undo deploy/x", "kubectl rollout status deploy/x"])).every((r) => r === undefined)).toBe(true)
  process.env.NAMI_UNDO_WITHOUT_LOOKING = "1"
  try {
    expect((await run("h", ["kubectl rollout undo deploy/x"]))[0]).toBeUndefined()
  } finally {
    delete process.env.NAMI_UNDO_WITHOUT_LOOKING
  }
})
