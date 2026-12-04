import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { agents, render } from "../script/build-agents"

test("the prompts nami reads are exactly what agent-src produces: edit a shared block once, then run script/build-agents.ts", () => {
  for (const file of agents()) expect(readFileSync(path.join(import.meta.dir, "..", "agent", file), "utf8")).toBe(render(file))
})

test("no agent prompt carries an unresolved marker", () => {
  for (const file of agents()) expect(render(file)).not.toContain("{{shared:")
})
