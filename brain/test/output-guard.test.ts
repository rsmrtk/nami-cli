import { expect, test } from "bun:test"
import { OutputGuard } from "../plugin/output-guard"

test("secrets are removed from tool output, IPs and names are kept", async () => {
  const hooks = await OutputGuard({} as never)
  const out = { title: "", metadata: {}, output: "pod api-7 10.0.3.4\nDB_PASSWORD=hunter2hunter2\nAKIAABCDEFGHIJKLMNOP\nBearer abcdefghijklmnop1234" }
  await hooks["tool.execute.after"]!({ tool: "bash", sessionID: "s", callID: "c", args: {} }, out)
  expect(out.output).toContain("10.0.3.4")
  expect(out.output).toContain("api-7")
  expect(out.output).not.toContain("hunter2")
  expect(out.output).not.toContain("AKIAABCDEFGHIJKLMNOP")
  expect(out.output).not.toContain("abcdefghijklmnop1234")
})
