import type { Plugin } from "@nami/plugin"
import { existsSync } from "node:fs"
import { readFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { readdirSync, realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { audit } from "../tool/_shared/audit"
import { evaluate, parsePolicy, PolicyError, type Rule } from "../tool/_shared/policy"

// Enforces .naki/policy.yaml on every shell command the agent runs, and keeps
// an audit trail. A broken policy file blocks the command (fail closed): a
// guardrail that silently stops working is worse than none.
// policy.<name>.yaml next to this plugin's folder (not policy.example.yaml). The plugin directory is a symlink into the repo,
// so look at both the link and the real path.
export function baselineRules(dirs = pluginDirs()): Rule[] {
  const seen = new Set<string>()
  const rules: Rule[] = []
  for (const dir of dirs) {
    let names: string[] = []
    try {
      names = readdirSync(dir).filter((n) => /^policy\..+\.yaml$/.test(n) && n !== "policy.example.yaml").sort()
    } catch {}
    for (const n of names) {
      if (seen.has(n)) continue
      seen.add(n)
      rules.push(...parsePolicy(readFileSync(path.join(dir, n), "utf-8")))
    }
  }
  return rules
}
function pluginDirs() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const out = [path.join(here, "..")]
  try {
    out.push(path.join(realpathSync(here), ".."))
  } catch {}
  return out
}

export const PolicyGuard: Plugin = async (ctx) => {
  const root = ctx.directory
  const file = path.join(root, ".naki", "policy.yaml")

  const load = async (): Promise<Rule[] | PolicyError> => {
    try {
      // Baseline policies shipped with the brain (policy.*.yaml) come FIRST: a project allow cannot override them.
      const base = baselineRules()
      if (!existsSync(file)) return base
      return [...base, ...parsePolicy(await readFile(file, "utf-8"))]
    } catch (error) {
      return error instanceof PolicyError ? error : new PolicyError(`cannot read ${file}`)
    }
  }

  return {
    "tool.execute.before": async (input, output) => {
      if (input.tool !== "bash") return
      const command = String(output.args?.command ?? "")
      const rules = await load()
      if (rules instanceof PolicyError) {
        await audit({ tool: "bash", command, verdict: "deny", reason: rules.message }, root)
        throw new Error(`Blocked: the project policy is unreadable (${rules.message}). Fix .naki/policy.yaml; commands stay blocked until then.`)
      }
      const verdict = evaluate(rules, command)
      await audit({ tool: "bash", command, verdict: verdict.effect, rule: verdict.rule, reason: verdict.reason }, root)
      if (verdict.effect === "deny") throw new Error(`Blocked by policy "${verdict.rule}": ${verdict.reason}. Do not try another way round it; tell the user what was blocked and why.`)
    },
  }
}
