import { parse } from "yaml"

// Guardrails enforced in code. The model is never asked to respect a rule: a
// command that matches a deny rule does not run (see plugin/policy-guard.ts).
// Rules live in <project>/.naki/policy.yaml — see policy.example.yaml.

export type Rule = { name: string; effect: "deny" | "allow"; reason: string; command: RegExp; namespaces: string[] }
export type Verdict = { effect: "allow" | "deny"; rule?: string; reason?: string }

export class PolicyError extends Error {}

export function parsePolicy(text: string): Rule[] {
  const doc = parse(text) as any
  const rules = doc?.rules
  if (!Array.isArray(rules)) throw new PolicyError("policy.yaml has no `rules:` list")
  return rules.map((r: any, i: number) => {
    const name = String(r?.name ?? `rule ${i + 1}`)
    if (r?.effect !== "deny" && r?.effect !== "allow") throw new PolicyError(`${name}: effect must be deny or allow`)
    if (!r?.reason) throw new PolicyError(`${name}: a rule without a reason cannot be explained to the person it blocks`)
    const source = r?.match?.command
    if (typeof source !== "string") throw new PolicyError(`${name}: match.command is required`)
    let command: RegExp
    try {
      command = new RegExp(source, "i")
    } catch {
      throw new PolicyError(`${name}: match.command is not a valid regular expression`)
    }
    const ns = r.match.namespace
    return { name, effect: r.effect, reason: String(r.reason), command, namespaces: ns === undefined ? [] : [].concat(ns).map(String) }
  })
}

const NAMESPACE = /(?:^|\s)(?:-n|--namespace)(?:\s*=\s*|\s+|(?=\S))\s*(?<v>'[^']*'|"[^"]*"|[^\s;|&]+)/g

// Every namespace the command names. `-A` is "every namespace", so a rule
// scoped to one namespace also matches it: the command reaches that namespace.
export function namespacesIn(command: string): string[] {
  const found = [...command.matchAll(NAMESPACE)].map((m) => m.groups!.v!.replace(/^['"]|['"]$/g, ""))
  if (/(?:^|\s)(?:-A|--all-namespaces)(?:\s|=true|$)/.test(command)) found.push("*")
  return found
}

// First matching deny wins; an explicit allow earlier in the list overrides a later deny.
export function evaluate(rules: Rule[], command: string): Verdict {
  const named = namespacesIn(command)
  for (const rule of rules) {
    if (!rule.command.test(command)) continue
    if (rule.namespaces.length && !named.some((n) => n === "*" || rule.namespaces.includes(n))) continue
    return rule.effect === "deny" ? { effect: "deny", rule: rule.name, reason: rule.reason } : { effect: "allow", rule: rule.name }
  }
  return { effect: "allow" }
}
