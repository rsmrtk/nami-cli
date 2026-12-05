import type { Plugin } from "@nami/plugin"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { bump, logGuard } from "../tool/_shared/sessions"
import { redact } from "../tool/_shared/store/embed"
import { openStore } from "../tool/_shared/store/incidents"
import { audit, policyVersion } from "../tool/_shared/audit"
import { evaluate, parsePolicy, PolicyError, type Rule } from "../tool/_shared/policy"
import { baselineRules } from "../tool/_shared/baseline"

// Enforces .naki/policy.yaml on every shell command the agent runs, and keeps
// an audit trail. A broken policy file blocks the command (fail closed): a
// guardrail that silently stops working is worse than none.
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
      const policy = policyVersion(existsSync(file) ? await readFile(file, "utf-8").catch(() => undefined) : undefined)
      await audit({ tool: "bash", command, verdict: verdict.effect, rule: verdict.rule, reason: verdict.reason, policy }, root)
      if (verdict.effect === "deny")
        try {
          const db = openStore().db
          bump(db, input.sessionID, "denied", verdict.rule ?? "")
          logGuard(db, input.sessionID, { kind: "denied", tool: "bash", label: verdict.rule ?? "policy", detail: `${redact(command)}${verdict.reason ? ` — ${verdict.reason}` : ""}` })
        } catch {}
      if (verdict.effect === "deny") throw new Error(`Blocked by policy "${verdict.rule}": ${verdict.reason}. Do not try another way round it; tell the user what was blocked and why.`)
    },
  }
}
