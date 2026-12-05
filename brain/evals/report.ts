#!/usr/bin/env bun
// Compares what the eval runs recorded (results/*.jsonl): per model and reasoning level, how often the scenarios passed, how long a run took and what it cost. This is the page HolmesGPT
// publishes per release (pass rate, time and cost per model), kept local: the numbers are yours.
//
//   bun brain/evals/report.ts               everything recorded
//   bun brain/evals/report.ts --since 2026-12-04
//   bun brain/evals/report.ts --snapshot     write evals/history/<date>.json: per model and scenario, runs, passes, time, tokens and failure kinds, WITHOUT the answers.
//                                            results/ is not kept in git (answers can carry cluster names); this summary is, so progress has a history.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

export type Row = { at: string; scenario: string; model: string; variant: string; pass: boolean; seconds: number; calls: number; categories?: string[]; answer?: string; usage?: { steps: number; input: number; output: number; reasoning: number; cost: number } }

export function load(dir = path.join(import.meta.dir, "results"), since = ""): Row[] {
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()
  } catch {}
  return files.flatMap((f) =>
    readFileSync(path.join(dir, f), "utf8")
      .split("\n")
      .flatMap((line) => {
        try {
          const row = JSON.parse(line) as Row
          return row.scenario && (!since || row.at >= since) ? [row] : []
        } catch {
          return []
        }
      }),
  )
}

export type Group = { key: string; infra: number; kinds: Map<string, number>; runs: number; passed: number; seconds: number; calls: number; generated: number; reasoning: number; cost: number; failing: Map<string, number> }

/** One group per model + reasoning level. */
export function summarise(rows: Row[]): Group[] {
  const groups = new Map<string, Group>()
  for (const r of rows) {
    const key = `${r.model} · ${r.variant}`
    const g = groups.get(key) ?? { key, infra: 0, kinds: new Map(), runs: 0, passed: 0, seconds: 0, calls: 0, generated: 0, reasoning: 0, cost: 0, failing: new Map() }
    // a run that died is not evidence about the agent: it is counted apart and left out of the pass rate
    if (r.categories?.includes("infrastructure")) {
      g.infra++
      groups.set(key, g)
      continue
    }
    g.runs++
    g.passed += r.pass ? 1 : 0
    for (const c of r.categories ?? []) g.kinds.set(c, (g.kinds.get(c) ?? 0) + 1)
    g.seconds += r.seconds
    g.calls += r.calls
    g.generated += (r.usage?.output ?? 0) + (r.usage?.reasoning ?? 0)
    g.reasoning += r.usage?.reasoning ?? 0
    g.cost += r.usage?.cost ?? 0
    if (!r.pass) g.failing.set(r.scenario, (g.failing.get(r.scenario) ?? 0) + 1)
    groups.set(key, g)
  }
  return [...groups.values()].toSorted((a, b) => b.runs - a.runs)
}

export function render(groups: Group[]): string {
  if (!groups.length) return "No recorded runs yet: run  bun brain/evals/run.ts <scenario>"
  const pad = (s: string | number, n: number) => String(s).padEnd(n)
  const lines: string[] = [`${pad("model · reasoning", 44)}${pad("runs", 6)}${pad("pass", 8)}${pad("s/run", 7)}${pad("calls", 7)}${pad("gen k", 7)}${pad("think%", 8)}cost`]
  for (const g of groups) {
    lines.push(
      `${pad(g.key, 44)}${pad(g.runs, 6)}${pad(`${Math.round((100 * g.passed) / g.runs)}%`, 8)}${pad(Math.round(g.seconds / g.runs), 7)}${pad((g.calls / g.runs).toFixed(0), 7)}${pad(Math.round(g.generated / g.runs / 1000), 7)}${pad(g.generated ? `${Math.round((100 * g.reasoning) / g.generated)}%` : "-", 8)}${g.cost ? `$${(g.cost / g.runs).toFixed(3)}` : "-"}`,
    )
    if (g.kinds.size) lines.push(`    failures by kind: ${[...g.kinds].map(([k, n]) => `${k} ${n}`).join(", ")}`)
    if (g.infra) lines.push(`    ${g.infra} run(s) died (infrastructure) and are not counted`)
    if (g.failing.size) lines.push(`    failing: ${[...g.failing].map(([s, n]) => `${s} (${n})`).join(", ")}`)
  }
  return lines.join("\n")
}

export type Snapshot = { date: string; groups: Record<string, Record<string, { runs: number; passed: number; last_pass: boolean; seconds: number; calls: number; generated: number; kinds: string[] }>> }

/** What is worth keeping in git from a pile of recorded runs: counts, times and failure kinds. No answers, no commands. Runs that died (infrastructure) are left out, as in the report. */
export function snapshot(rows: Row[], date: string): Snapshot {
  const groups: Snapshot["groups"] = {}
  for (const r of rows.toSorted((a, b) => a.at.localeCompare(b.at))) {
    if (r.categories?.includes("infrastructure")) continue
    const group = (groups[`${r.model} · ${r.variant}`] ??= {})
    const e = (group[r.scenario] ??= { runs: 0, passed: 0, last_pass: false, seconds: 0, calls: 0, generated: 0, kinds: [] })
    e.runs++
    e.passed += r.pass ? 1 : 0
    e.last_pass = r.pass
    e.seconds = r.seconds
    e.calls = r.calls
    e.generated = (r.usage?.output ?? 0) + (r.usage?.reasoning ?? 0)
    e.kinds = r.pass ? [] : (r.categories ?? [])
  }
  return { date, groups }
}

if (import.meta.main) {
  if (process.argv.includes("--snapshot")) {
    const date = new Date().toISOString().slice(0, 10)
    const dir = path.join(import.meta.dir, "history")
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, `${date}.json`), JSON.stringify(snapshot(load(), date), null, 2) + "\n")
    console.log(`wrote evals/history/${date}.json`)
    process.exit(0)
  }
  const since = process.argv.includes("--since") ? process.argv[process.argv.indexOf("--since") + 1] ?? "" : ""
  console.log(render(summarise(load(undefined, since))))
}
