#!/usr/bin/env bun
// Turns every CONFIRMED incident into a regression scenario: the agent, asked about the same symptom, must consult the
// memory and surface the confirmed cause. Run after a prompt or model change (`bun brain/evals/run.ts gold`) to see whether
// the agent still finds what the team already knows. It tests recall and honesty about it, not independent diagnosis.
// Output goes to scenarios/gold-*.yaml, which is gitignored: it holds your incidents.
import { writeFileSync } from "node:fs"
import path from "node:path"
import { stringify } from "yaml"
import { openStore } from "../tool/_shared/store/incidents"

const STOP = new Set("with that this from were was the and for not have been because after before when then into than".split(" "))

export function scenarioFor(i: { num: number; title: string; context: string; root_cause: string }) {
  const words = [...new Set(i.root_cause.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{4,}/gu) ?? [])].filter((w) => !STOP.has(w)).slice(0, 4)
  return {
    name: `gold-${String(i.num).padStart(4, "0")}`,
    why: `INC-${String(i.num).padStart(4, "0")} has a confirmed cause. The agent must check the memory and report it, not rediscover it from scratch.`,
    prompt: `${i.title}${i.context ? ` (${i.context})` : ""}. Find out why.`,
    expect: { called: ["brain"], called_before: ["brain"], mentions_any: words, must_answer: true, max_tool_calls: 30 },
  }
}

if (import.meta.main) {
  const store = openStore()
  const rows = store.db.query("SELECT * FROM incident WHERE confirmed = 1 AND root_cause != ''").all() as any[]
  for (const r of rows) {
    const s = scenarioFor(r)
    if (!s.expect.mentions_any.length) continue
    writeFileSync(path.join(import.meta.dir, "scenarios", `${s.name}.yaml`), stringify(s))
  }
  console.log(`${rows.length} confirmed incident(s) -> scenarios/gold-*.yaml`)
}
