import { expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"

// Dependencies flow inward, as in the reference project's architecture guards: the shared core (tool/_shared) knows nothing of the tools, the plugins or the scripts that use it; a plugin reaches the
// core and not a tool; a tool reaches the core and the plugin API. A cycle or an upward import turns "a guard that is tested" into "a guard that is tested only with its neighbours loaded".
const brain = path.resolve(import.meta.dir, "..")

function files(dir: string, ext = ".ts"): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    if (name === "node_modules") return []
    return statSync(full).isDirectory() ? files(full, ext) : full.endsWith(ext) ? [full] : []
  })
}

/** What a file imports: relative specifiers (resolved against the file) and package names. */
function imports(file: string): { relative: string[]; packages: string[] } {
  const text = readFileSync(file, "utf8")
  const specs = [...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^"'\n]*?from\s+["']([^"']+)["']/g)].map((m) => m[1]!).concat([...text.matchAll(/(?:^|[^\w.])import\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!))
  return {
    relative: specs.filter((s) => s.startsWith(".")).map((s) => path.resolve(path.dirname(file), s)),
    packages: specs.filter((s) => !s.startsWith(".")),
  }
}

const within = (target: string, dir: string) => target === dir || target.startsWith(dir + path.sep)
const rel = (f: string) => path.relative(brain, f)

test("the shared core imports nothing from tools, plugins, scripts, evals or tests", () => {
  for (const file of files(path.join(brain, "tool", "_shared"))) {
    for (const target of imports(file).relative) {
      const ok = within(target, path.join(brain, "tool", "_shared"))
      expect(ok, `${rel(file)} imports ${rel(target)}: the core must not depend on what depends on it`).toBe(true)
    }
  }
})

test("a plugin imports the shared core and the plugin API, never a tool, another plugin's internals or a script", () => {
  for (const file of files(path.join(brain, "plugin"))) {
    for (const target of imports(file).relative) {
      const ok = within(target, path.join(brain, "tool", "_shared")) || path.dirname(target) === path.join(brain, "plugin")
      expect(ok, `${rel(file)} imports ${rel(target)}`).toBe(true)
    }
  }
})

test("a tool imports its shared core and the plugin API; no tool imports another tool or a plugin", () => {
  for (const file of files(path.join(brain, "tool")).filter((f) => !f.includes(`${path.sep}_shared${path.sep}`))) {
    for (const target of imports(file).relative) {
      const ok = within(target, path.join(brain, "tool", "_shared"))
      expect(ok, `${rel(file)} imports ${rel(target)}`).toBe(true)
    }
  }
})

test("only the guard-facing core is allowed in the eval harness and the scripts: no import of a tool or a plugin", () => {
  for (const file of [...files(path.join(brain, "evals")), ...files(path.join(brain, "script"))]) {
    for (const target of imports(file).relative) {
      const forbidden = within(target, path.join(brain, "plugin")) || (within(target, path.join(brain, "tool")) && !within(target, path.join(brain, "tool", "_shared")))
      expect(forbidden, `${rel(file)} imports ${rel(target)}`).toBe(false)
    }
  }
})

test("the core has no import cycle", () => {
  const core = files(path.join(brain, "tool", "_shared")).map((f) => f.replace(/\.ts$/, ""))
  const graph = new Map(core.map((f) => [f, imports(f + ".ts").relative.map((t) => t.replace(/\.(ts|js)$/, "")).filter((t) => core.includes(t))]))
  const visiting = new Set<string>()
  const done = new Set<string>()
  const cycle: string[] = []
  const visit = (node: string, trail: string[]) => {
    if (done.has(node) || cycle.length) return
    if (visiting.has(node)) return void cycle.push(...trail.slice(trail.indexOf(node)), node)
    visiting.add(node)
    for (const next of graph.get(node) ?? []) visit(next, [...trail, node])
    visiting.delete(node)
    done.add(node)
  }
  for (const node of graph.keys()) visit(node, [])
  expect(cycle.map(rel), "an import cycle in the shared core").toEqual([])
})

test("the checker itself sees imports (a guard that finds nothing proves nothing)", () => {
  const found = imports(path.join(brain, "plugin", "summary-guard.ts")).relative.map(rel)
  expect(found).toContain(path.join("tool", "_shared", "changes"))
  expect(imports(path.join(brain, "tool", "k8s-triage.ts")).packages).toContain("@nami/plugin")
  expect(files(path.join(brain, "tool", "_shared")).length).toBeGreaterThan(20)
})
