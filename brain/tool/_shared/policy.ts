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
    // Borrowed from Codex's execpolicy: a rule carries examples that must match and must not match, checked when the policy
    // loads. A regular expression nobody tried against a real command is a wish; a wrong example fails the load (fail closed).
    const hits = (c: string) => command.test(c) || command.test(normalizeCommand(c))
    const examples = (r?.examples ?? {}) as { match?: unknown; not_match?: unknown }
    for (const c of [].concat((examples.match ?? []) as never)) if (!hits(String(c))) throw new PolicyError(`${name}: the example \`${c}\` is listed under examples.match but the rule does not match it`)
    for (const c of [].concat((examples.not_match ?? []) as never)) if (hits(String(c))) throw new PolicyError(`${name}: the example \`${c}\` is listed under examples.not_match but the rule matches it`)
    const ns = r.match.namespace
    return { name, effect: r.effect, reason: String(r.reason), command, namespaces: ns === undefined ? [] : [].concat(ns).map(String) }
  })
}

// The shell reads `kubectl del""ete`, `kubectl 'delete'`, `kubectl\ndelete` and `kube\ctl` as plain `kubectl delete`; a regular
// expression over the raw text does not. Rules are therefore tried on the raw command AND on this spelled-out form.
export function normalizeCommand(command: string): string {
  return command
    .replace(/\\\r?\n/g, " ")
    .replace(/\\(?=[A-Za-z])/g, "")
    .replace(/["']/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

const NAMESPACE = /(?:^|\s)(?:-n|--namespace)(?:\s*=\s*|\s+|(?=\S))\s*(?<v>'[^']*'|"[^"]*"|[^\s;|&]+)/g

// Every namespace the command names. `-A` is "every namespace", so a rule
// scoped to one namespace also matches it: the command reaches that namespace.
export function namespacesIn(command: string): string[] {
  const found = [...command.matchAll(NAMESPACE)].map((m) => m.groups!.v!.replace(/^['"]|['"]$/g, ""))
  if (/(?:^|\s)(?:-A|--all-namespaces)(?:\s|=true|$)/.test(command)) found.push("*")
  return found
}

// A rule scoped to a namespace also catches a command that names none (see `unnamed` below).
// First matching deny wins; an explicit allow earlier in the list overrides a later deny.
export function evaluate(rules: Rule[], command: string): Verdict {
  const spelled = normalizeCommand(command)
  const named = [...new Set([...namespacesIn(command), ...namespacesIn(spelled)])]
  for (const rule of rules) {
    if (!rule.command.test(command) && !rule.command.test(spelled)) continue
    // A command with no -n goes to the namespace the kubeconfig context defaults to, which the rule cannot see. For a DENY rule that
    // is a match (blocking too much is the safe mistake); an ALLOW rule never matches on a namespace it could not read.
    const unnamed = named.length === 0 && rule.namespaces.length > 0
    if (unnamed && rule.effect === "allow") continue
    if (rule.namespaces.length && !unnamed && !named.some((n) => n === "*" || rule.namespaces.includes(n))) continue
    return rule.effect === "deny" ? { effect: "deny", rule: rule.name, reason: rule.reason } : { effect: "allow", rule: rule.name }
  }
  return { effect: "allow" }
}
