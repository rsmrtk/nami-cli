import { beforeEach, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import brain from "../tool/brain"

beforeEach(() => {
  process.env.HM_INCIDENTS_DB = path.join(mkdtempSync(path.join(tmpdir(), "brain-")), "i.db")
  delete process.env.HM_EMBED_URL
})
const run = async (args: Record<string, unknown>) => ((await (brain as any).execute(args, {})) as { output: string }).output

test("the agent's investigation: open, note, cause, ask to confirm, and confirm only with the user's word", async () => {
  expect(await run({ action: "open", text: "checkout pods evicted", severity: "sev2" })).toContain("INC-0001 opened and current")
  await run({ action: "note", text: "memory climbs after every deploy" })
  expect(await run({ action: "todo", text: "raise the limit" })).toContain("to-do added")
  expect(await run({ action: "set_cause", text: "memory limit too low" })).toContain("UNCONFIRMED")
  expect(await run({ action: "confirm" })).toContain("only a person promotes")
  expect(await run({ action: "show" })).not.toContain("CONFIRMED")
  expect(await run({ action: "confirm", user_confirmed: true })).toContain("GOLD")
  expect(await run({ action: "show" })).toContain("CONFIRMED")
})

test("recall rests on gold and says when something is only silver", async () => {
  await run({ action: "lesson", text: "Evicted pods after a deploy usually mean the memory limit is too low for the new image." })
  const first = await run({ action: "recall", text: "pods evicted memory limit" })
  expect(first).toContain("[SILVER]")
  expect(first).toContain("say so when you rely on it")
  await run({ action: "open", text: "pods evicted after deploy" })
  await run({ action: "set_cause", text: "memory limit too low" })
  await run({ action: "confirm", user_confirmed: true })
  const second = await run({ action: "recall", text: "pods evicted memory limit" })
  expect(second.indexOf("[GOLD]")).toBeGreaterThan(-1)
  expect(second.indexOf("[GOLD]")).toBeLessThan(second.indexOf("[SILVER]"))
})

test("it refuses instead of guessing, and a secret in a lesson is not stored", async () => {
  expect(await run({ action: "note", text: "x" })).toContain("no incident is being worked on")
  expect(await run({ action: "recall" })).toContain("recall needs text")
  expect(await run({ action: "recall", text: "nothing like this exists anywhere" })).toContain("Treat it as new")
  await run({ action: "lesson", text: "The connection string was password=hunter2xyz in the deployment env." })
  expect(await run({ action: "recall", text: "connection string deployment" })).not.toContain("hunter2xyz")
  expect(await run({ action: "overview" })).toContain("0 incidents")
})
