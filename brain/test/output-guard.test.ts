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

test("hashes and URL paths are not mistaken for secrets, a real-looking blob is, and the log shows where and a masked example", async () => {
  const { redactSecrets, secretFindings } = await import("../tool/_shared/store/embed")
  const sha = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  const path = "https://aws.amazon.com/ec2/instance-types/accelerated/computing/pricing/ondemand/overview/page"
  const noise = `${sha} ${path} /usr/local/share/applications/accelerated/computing/instancetypes`
  expect(redactSecrets(noise)).toBe(noise)
  const blob = "Zm9vYmFyQmF6UXV4MTIzNDU2Nzg5MEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFla"
  const text = `data: ${blob}`
  expect(redactSecrets(text)).toBe("data: [blob]")
  const [found] = secretFindings(text)
  expect(found).toMatchObject({ kind: "long base64 blob", count: 1 })
  expect(found!.sample).toContain("data:")
  expect(found!.sample).toContain("starts Zm9v")
  expect(found!.sample).not.toContain(blob)
})

test("a password in a URL is found and removed, and the log names the kind", async () => {
  const { redactSecrets, secretFindings } = await import("../tool/_shared/store/embed")
  const text = "DATABASE_URL=postgres://app:hunter2hunter2@db.internal:5432/shop"
  expect(redactSecrets(text)).not.toContain("hunter2")
  expect(secretFindings(text).map((f) => f.kind)).toContain("password in a URL")
})
