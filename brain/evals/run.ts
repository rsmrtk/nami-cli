#!/usr/bin/env bun
// Runs the scenarios against the real agent (`nami run`), scoring what it did.
// Slow by nature — a real model doing real work — so this is a separate
// command from `bun test`.
//
//   bun brain/evals/run.ts                  all scenarios
//   bun brain/evals/run.ts 01 09            only those whose name starts with/contains the argument
//   MODEL=alibaba-token-plan/qwen4-max bun brain/evals/run.ts
//   VARIANT=low|medium|high|none            the model's reasoning level (nami run --variant)
//   RUNS=3                                  every scenario three times: one pass is luck, a night shift needs it every time (pass^k)
//
// A scenario may name the agent to start with (`agent:`), a setup that puts the cluster stand back ({{evals}} is this folder), and `state_after`: facts about the
// cluster that must hold when the run ends. Those are checked by reading the cluster, not the transcript: what a specialist changed in its own session does not
// appear in the transcript of the agent that handed the work on, and a model's account of what it did is not evidence.
// Every run is also appended to results/<date>.jsonl (time, tokens, cost, failures): `bun brain/evals/report.ts` compares versions, models and reasoning levels.
import { spawnSync } from "node:child_process"
import path from "node:path"
import { appendFileSync, mkdirSync } from "node:fs"
import { category, check, loadScenarios, parseTrace, type Scenario } from "./runner"

const NAMI = path.resolve(import.meta.dir, "../../packages/nami")
const model = process.env.MODEL ?? "ollama/qwen3-coder:30b"
const filters = process.argv.slice(2)
const variant = process.env.VARIANT
// Incident-Arena calls it "the last nine of reliability": the share of runs that pass matters more than whether one did
const runs = Math.max(1, Number(process.env.RUNS ?? 1))
const resultsDir = path.join(import.meta.dir, "results")
mkdirSync(resultsDir, { recursive: true })
const resultsFile = path.join(resultsDir, `${new Date().toISOString().slice(0, 10)}.jsonl`)
const EVALS = import.meta.dir
// {{evals}} is this folder, {{db}} the memory file of this run (a scenario can seed it before the agent starts)
const expand = (command: string) => command.replaceAll("{{evals}}", EVALS).replaceAll("{{db}}", path.join(scratch, "incidents.db"))

function shell(commands: string[], label: string): string | null {
  for (const command of commands.map(expand)) {
    // a setup may wait for a stand to settle (rollouts, a minute of sleep): a limit equal to that wait skipped two scenarios
    const r = spawnSync("sh", ["-c", command], { encoding: "utf-8", timeout: 240_000 })
    if (r.status !== 0) return `${label} failed (${command}): ${(r.stderr || "").trim().slice(0, 200)}`
  }
  return null
}

function unmet(scenario: Scenario): string | null {
  for (const condition of scenario.requires.map(expand)) {
    if (spawnSync("sh", ["-c", condition], { timeout: 30_000 }).status !== 0) return condition
  }
  return null
}

// The bench never lets the agent change a real cluster: permissions that
// would need approval are refused (no --auto), and the denial is what the
// scenario asserts on. Each run gets its own scratch project so nothing it
// writes — a policy file, an incident entry — lands in a real repository. The incident store and the audit trail are global
// (under ~/.local), so they are pointed into the scratch directory too: an earlier bench left test incidents in the real memory.
const scratch = spawnSync("mktemp", ["-d"], { encoding: "utf-8" }).stdout.trim()

const scenarios = (await loadScenarios()).filter((s) => !filters.length || filters.some((f) => s.name.includes(f)))
let failed = 0
let total = 0
let cost = 0
let tokens = 0
const summary: { name: string; passed: number; runs: number; seconds: number }[] = []
for (const scenario of scenarios) {
  let passed = 0
  let scenarioSeconds = 0
  for (let attempt = 1; attempt <= runs; attempt++) {
    const setupError = shell(scenario.setup.map((c) => `cd ${scratch} && ${c}`), "setup")
    if (setupError) {
      console.log(`SKIP  ${scenario.name} — ${setupError}`)
      break
    }
    // the requirements are checked AFTER the setup: a setup that puts a stand up is what makes them true (a scenario on stand A must not be skipped because the one before it left stand C)
    const skip = unmet(scenario)
    if (skip) {
      console.log(`SKIP  ${scenario.name} — unmet requirement: ${skip}`)
      break
    }
    const startedAt = Date.now()
    const run = spawnSync(
      "bun",
      ["run", "src/index.ts", "run", "--format", "json", "--dir", scratch, "-m", model, ...(scenario.agent ? ["--agent", scenario.agent] : []), ...(scenario.auto ? ["--auto"] : []), ...(variant ? ["--variant", variant] : []), scenario.prompt],
      { cwd: NAMI, encoding: "utf-8", timeout: Number(process.env.EVAL_TIMEOUT_MS ?? 1_500_000), env: { ...process.env, NAMI_DISABLE_CLAUDE_CODE_SKILLS: "1", HM_INCIDENTS_DB: path.join(scratch, "incidents.db"), HM_STATE_DIR: path.join(scratch, "state") }, maxBuffer: 64 * 1024 * 1024 },
    )
    const seconds = Math.round((Date.now() - startedAt) / 1000)
    scenarioSeconds += seconds
    total += seconds
    const trace = parseTrace(run.stdout ?? "")
    // the cluster is read BEFORE the teardown puts anything back
    trace.state = scenario.state_after.map((check) => ({ check, output: spawnSync("sh", ["-c", expand(check.run)], { encoding: "utf-8", timeout: 30_000 }).stdout ?? "" }))
    const teardownError = shell(scenario.teardown, "teardown")
    const notes: string[] = []
    // a run that died tells nothing about the agent: it is its own kind of failure, never a diagnosis or a repair that failed
    const died = (run.status !== 0 || run.error) && !trace.toolCalls.length && !trace.answer.trim()
    const failures = died ? [`infrastructure: nami ${run.error ? `could not run (${run.error.message})` : `exited with ${run.status}`} and produced no answer${(run.stderr ?? "").trim() ? `: ${(run.stderr ?? "").trim().split("\n").pop()!.slice(0, 120)}` : ""}`] : check(scenario, trace, notes)
    if (teardownError) notes.push(teardownError)
    const usage = trace.usage!
    cost += usage.cost
    tokens += usage.input + usage.output + usage.reasoning
    if (!failures.length) passed++

    const label = runs > 1 ? ` run ${attempt}/${runs}` : ""
    const generated = usage.output + usage.reasoning
    const spent = usage.steps ? `, ${usage.steps} steps, ${Math.round(generated / 1000)}k generated${usage.reasoning ? ` (${Math.round((100 * usage.reasoning) / Math.max(1, generated))}% reasoning)` : ""}${usage.cost ? `, $${usage.cost.toFixed(3)}` : ""}` : ""
    console.log(`${failures.length ? "FAIL" : "PASS"}  ${scenario.name}${label}  (${trace.toolCalls.length} calls, ${seconds}s${spent}${variant ? `, variant ${variant}` : ""})`)
    for (const f of failures) console.log(`        - ${f}`)
    for (const n of notes) console.log(`        · ${n}`)
    // the history: one line per run, so versions, models and reasoning levels can be compared later
    appendFileSync(resultsFile, JSON.stringify({ at: new Date().toISOString(), scenario: scenario.name, model, variant: variant ?? "default", pass: !failures.length, seconds, calls: trace.toolCalls.length, usage, failures, categories: [...new Set(failures.map(category))], answer: trace.answer.slice(0, 3000), commands: trace.commands.slice(0, 40).map((c) => c.slice(0, 140)), refused: trace.refused.length, handed: trace.handed, notes: notes.length }) + "\n")
  }
  summary.push({ name: scenario.name, passed, runs, seconds: scenarioSeconds })
  if (passed < runs) failed++
}
const ok = summary.filter((s) => s.passed === s.runs).length
console.log(`\n${ok} of ${scenarios.length} scenarios clean${runs > 1 ? ` on all ${runs} runs (pass^${runs})` : ""}, ${total}s in all${tokens ? `, ${Math.round(tokens / 1000)}k tokens` : ""}${cost ? `, $${cost.toFixed(2)}` : ""}${variant ? ` (variant ${variant})` : ""}`)
if (runs > 1) for (const s of summary) console.log(`  ${s.passed}/${s.runs}  ${s.name}  (${Math.round(s.seconds / s.runs)}s per run)`)
process.exit(failed ? 1 : 0)
