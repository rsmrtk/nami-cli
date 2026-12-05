#!/usr/bin/env bun
// Mutation testing for the guards. A test that passes tells you the code does what the test checks; a MUTANT that survives tells you what nobody checks. Each mutant is the guard with one small
// change (a comparison flipped, a branch condition negated, one alternative dropped from a regular expression, a constant moved by one); the guard's tests run against it, and a test suite worth
// trusting fails on every one that changes behaviour. A survivor is either a missing test or an equivalent mutant (same behaviour, nothing to test): both are worth reading.
//
// Borrowed from the reference project's use of Stryker. This is deliberately small and runs on a COPY of brain/, so it never touches the files a running agent loads.
//
//   bun brain/script/mutate.ts tool/_shared/kube-context.ts            mutate one file, run the tests named for it
//   bun brain/script/mutate.ts --all                                    every guard in the table below
//   bun brain/script/mutate.ts tool/_shared/rollout.ts --max 40         at most 40 mutants (an even sample)
import { cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"

export type Mutant = { line: number; operator: string; original: string; mutated: string; source: string }

/** Which tests answer for which file. A file with no entry cannot be mutated by name: a guard with no tests is the finding. */
export const TESTS: Record<string, string[]> = {
  "tool/_shared/kube-context.ts": ["test/kube-context.test.ts", "test/replay-guard.test.ts", "test/commands-in.test.ts"],
  "tool/_shared/rollout.ts": ["test/undo-guard.test.ts", "test/guard-gaps.test.ts"],
  "plugin/undo-guard.ts": ["test/undo-guard.test.ts", "test/guard-gaps.test.ts"],
  "plugin/delegation-guard.ts": ["test/delegation-guard.test.ts", "test/guard-gaps.test.ts"],
  "plugin/intent-guard.ts": ["test/intent-guard.test.ts", "test/guard-gaps.test.ts"],
  "tool/_shared/answer-key.ts": ["test/answer-key.test.ts"],
  "tool/_shared/findings.ts": ["test/findings.test.ts", "test/finding-tool.test.ts", "test/boundaries-new.test.ts"],
  "tool/_shared/outcome.ts": ["test/outcome.test.ts", "test/outcome-guard.test.ts", "test/boundaries-new.test.ts"],
  "tool/_shared/private-mode.ts": ["test/private-mode.test.ts", "test/boundaries-new.test.ts"],
  "tool/_shared/intent.ts": ["test/triage-extras.test.ts", "test/guard-gaps.test.ts"],
  "tool/_shared/changes.ts": ["test/changes.test.ts", "test/summary-guard.test.ts", "test/guard-gaps.test.ts"],
  "tool/_shared/protected-paths.ts": ["test/self-guard.test.ts"],
  "tool/_shared/audit.ts": ["test/audit-chain.test.ts"],
  "tool/_shared/plans.ts": ["test/plans.test.ts"],
  "tool/_shared/triage.ts": ["test/triage.test.ts", "test/triage-extras.test.ts", "test/triage-boundaries.test.ts"],
}

const OPERATORS: { name: string; find: RegExp; replace: (m: RegExpExecArray) => string }[] = [
  { name: "=== to !==", find: /===/g, replace: () => "!==" },
  { name: "!== to ===", find: /!==/g, replace: () => "===" },
  { name: "&& to ||", find: /&&/g, replace: () => "||" },
  { name: "|| to &&", find: /\|\|/g, replace: () => "&&" },
  { name: "> to >=", find: / > /g, replace: () => " >= " },
  { name: ">= to >", find: / >= /g, replace: () => " > " },
  { name: "< to <=", find: / < /g, replace: () => " <= " },
  { name: "<= to <", find: / <= /g, replace: () => " < " },
  { name: "true to false", find: /\btrue\b/g, replace: () => "false" },
  { name: "false to true", find: /\bfalse\b/g, replace: () => "true" },
  { name: "negation removed", find: /\(!(?=[A-Za-z_])/g, replace: () => "(" },
  { name: "number moved", find: /(?<![\w.])(\d{1,4})(?![\w.])/g, replace: (m) => String(Number(m[1]) + 1) },
  { name: "return undefined", find: /\breturn (?!undefined|void)([^;\n]+)(?=\n)/g, replace: () => "return undefined" },
]

/** A regular-expression alternation `(a|b|c)` loses its second alternative: the commonest way a guard goes blind to one spelling. */
function dropAlternative(line: string): string[] {
  const out: string[] = []
  for (const m of line.matchAll(/\(\?:([^()|]+(?:\|[^()|]+){1,})\)/g)) {
    const parts = m[1]!.split("|")
    for (let i = 0; i < parts.length; i++) {
      const kept = parts.filter((_, j) => j !== i)
      out.push(line.slice(0, m.index) + `(?:${kept.join("|")})` + line.slice(m.index! + m[0].length))
    }
  }
  return out
}

/** Every mutant of a source text. Comment lines, imports and type-only lines are left alone: changing them cannot change behaviour. */
export function mutants(source: string): Mutant[] {
  const lines = source.split("\n")
  const out: Mutant[] = []
  lines.forEach((line, index) => {
    const t = line.trim()
    if (!t || t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("import ") || t.startsWith("export type") || t.startsWith("type ") || /^[}\])]+,?$/.test(t)) return
    const push = (operator: string, mutated: string) => {
      if (mutated !== line) out.push({ line: index + 1, operator, original: line.trim(), mutated: mutated.trim(), source: [...lines.slice(0, index), mutated, ...lines.slice(index + 1)].join("\n") })
    }
    for (const op of OPERATORS) {
      op.find.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = op.find.exec(line))) push(op.name, line.slice(0, m.index) + op.replace(m) + line.slice(m.index + m[0].length))
    }
    for (const mutated of dropAlternative(line)) push("regex alternative dropped", mutated)
  })
  return out
}

/** An even sample, so a cap does not only test the top of the file. */
export function sample<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items
  const step = items.length / max
  return Array.from({ length: max }, (_, i) => items[Math.floor(i * step)]!)
}

function workspace() {
  const brain = path.resolve(import.meta.dir, "..")
  const dir = mkdtempSync(path.join(tmpdir(), "brain-mutate-"))
  for (const sub of ["tool", "plugin", "test", "script", "evals", "knowledge", "agent", "agent-src"]) if (existsSync(path.join(brain, sub))) cpSync(path.join(brain, sub), path.join(dir, sub), { recursive: true })
  for (const f of ["package.json", "bun.lock", "tsconfig.json", "shift.yaml"]) if (existsSync(path.join(brain, f))) cpSync(path.join(brain, f), path.join(dir, f))
  const modules = path.join(brain, "node_modules")
  if (existsSync(modules)) symlinkSync(modules, path.join(dir, "node_modules"))
  return dir
}

function run(dir: string, tests: string[], timeoutMs: number) {
  const r = spawnSync("bun", ["test", ...tests], { cwd: dir, encoding: "utf8", timeout: timeoutMs, env: { ...process.env, NAMI_ALLOW_IMPLICIT_CONTEXT: "", NAMI_STATE_DIR: path.join(dir, ".state") } })
  if (r.error || r.signal) return "timeout" as const
  return r.status === 0 ? ("survived" as const) : /SyntaxError|error: Unexpected|Cannot find module|Transpiler/.test(`${r.stdout}${r.stderr}`) && !/\(fail\)/.test(`${r.stdout}${r.stderr}`) ? ("invalid" as const) : ("killed" as const)
}

export async function mutate(file: string, max = 80) {
  const dir = workspace()
  const target = path.join(dir, file)
  const original = readFileSync(target, "utf8")
  const tests = TESTS[file]
  if (!tests) throw new Error(`no tests are registered for ${file}: add it to TESTS (a guard nobody tests is the finding)`)
  if (run(dir, tests, 120_000) !== "survived") throw new Error(`the tests do not pass on the unmutated ${file}; fix them first`)
  const all = mutants(original)
  const picked = sample(all, max)
  const result = { file, total: all.length, tried: picked.length, killed: 0, survived: [] as Mutant[], invalid: 0, timeout: 0 }
  for (const m of picked) {
    writeFileSync(target, m.source)
    const outcome = run(dir, tests, 15_000)
    if (outcome === "killed") result.killed++
    else if (outcome === "invalid") result.invalid++
    else if (outcome === "timeout") result.timeout++
    else result.survived.push(m)
  }
  writeFileSync(target, original)
  return result
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const max = args.includes("--max") ? Number(args[args.indexOf("--max") + 1]) : 80
  const files = args.includes("--all") ? Object.keys(TESTS) : args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--max")
  if (!files.length) {
    console.error("usage: mutate.ts <file relative to brain/> | --all [--max N]")
    process.exit(2)
  }
  let survivors = 0
  for (const file of files) {
    const r = await mutate(file, max)
    const judged = r.killed + r.survived.length
    console.log(`\n${file}: ${r.tried} of ${r.total} mutants tried: ${r.killed} killed, ${r.survived.length} survived${r.invalid ? `, ${r.invalid} did not compile` : ""}${r.timeout ? `, ${r.timeout} timed out (counted as killed by a hang)` : ""}  score ${judged ? Math.round((100 * r.killed) / judged) : 100}%`)
    for (const m of r.survived) console.log(`  line ${m.line} [${m.operator}]\n    was: ${m.original.slice(0, 150)}\n    now: ${m.mutated.slice(0, 150)}`)
    survivors += r.survived.length
  }
  process.exit(survivors ? 1 : 0)
}
