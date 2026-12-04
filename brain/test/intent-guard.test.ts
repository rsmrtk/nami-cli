import { expect, test } from "bun:test"
import { IntentGuard } from "../plugin/intent-guard"

async function blocked(tool: string, args: Record<string, unknown>) {
  const guard = await IntentGuard({} as never)
  try {
    await guard["tool.execute.before"]!({ tool, sessionID: "s", callID: "c" } as never, { args } as never)
    return false
  } catch {
    return true
  }
}

test("an agent cannot write or edit the intent file by any route, and can read it", async () => {
  expect(await blocked("write", { filePath: "/repo/.naki/intent.yaml", content: "x" })).toBe(true)
  expect(await blocked("edit", { filePath: ".naki/intent.yaml" })).toBe(true)
  expect(await blocked("bash", { command: "echo 'intentional: []' > .naki/intent.yaml" })).toBe(true)
  expect(await blocked("bash", { command: "cat x >> .naki/intent.yml" })).toBe(true)
  expect(await blocked("bash", { command: "sed -i 's/a/b/' .naki/intent.yaml" })).toBe(true)
  expect(await blocked("bash", { command: "tee .naki/intent.yaml < f" })).toBe(true)
  expect(await blocked("bash", { command: "ls; rm .naki/intent.yaml" })).toBe(true)
  expect(await blocked("bash", { command: "cat .naki/intent.yaml" })).toBe(false)
  expect(await blocked("bash", { command: "grep web-ok .naki/intent.yaml | head" })).toBe(false)
  expect(await blocked("write", { filePath: "/repo/notes.md", content: "x" })).toBe(false)
  expect(await blocked("bash", { command: "kubectl --context k get pods" })).toBe(false)
})
