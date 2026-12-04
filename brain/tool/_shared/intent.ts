import { readFileSync } from "node:fs"
import path from "node:path"
import { parse } from "yaml"

// "This is on purpose." A finding that a person has declared intentional is not a problem to raise every shift: the agent cannot know it from the cluster (web-ok burns a core in a loop because it is the
// load generator of a capacity test), and asking about it each time is the noise that makes people stop reading. The declaration is a file a PERSON writes (.naki/intent.yaml), with a reason, an owner and
// an end date: after that date it stops applying and the finding comes back. It is read as data and never as an instruction, and agents may not write it (plugin/intent-guard.ts).
//
//   intentional:
//     - match: Deployment/web-ok          # the owner of the finding: exact, or a glob with *
//       what: "restart"                   # optional: a word from the finding's text
//       reason: load generator for the capacity test
//       owner: sre-team
//       until: 2026-12-31                 # required: nothing is intentional forever
export type Intent = { match: string; what?: string; reason: string; owner: string; until: string }
export type Declared = { intent: Intent; expired: boolean }

export const INTENT_PATH = path.join(".naki", "intent.yaml")

export function parseIntent(text: string): { intents: Intent[]; problems: string[] } {
  const intents: Intent[] = []
  const problems: string[] = []
  let data: unknown
  try {
    data = parse(text)
  } catch (error) {
    return { intents, problems: [`not valid YAML: ${(error as Error).message.split("\n")[0]}`] }
  }
  const list = (data as { intentional?: unknown } | null)?.intentional
  if (!Array.isArray(list)) return { intents, problems: list === undefined && data ? ["no `intentional:` list"] : [] }
  list.forEach((raw, i) => {
    const r = raw as Record<string, unknown>
    const text = (k: string) => (typeof r?.[k] === "string" ? (r[k] as string).trim() : r?.[k] instanceof Date ? (r[k] as Date).toISOString().slice(0, 10) : "")
    const missing = ["match", "reason", "owner", "until"].filter((k) => !text(k))
    if (missing.length) return problems.push(`entry ${i + 1}: missing ${missing.join(", ")} (an exception without a reason, an owner and an end date is not accepted)`)
    if (Number.isNaN(Date.parse(text("until")))) return problems.push(`entry ${i + 1}: until "${text("until")}" is not a date`)
    intents.push({ match: text("match"), what: text("what") || undefined, reason: text("reason"), owner: text("owner"), until: text("until") })
  })
  return { intents, problems }
}

export function loadIntent(root: string): { intents: Intent[]; problems: string[] } {
  try {
    return parseIntent(readFileSync(path.join(root, INTENT_PATH), "utf8"))
  } catch {
    return { intents: [], problems: [] } // no file: nothing is declared
  }
}

const glob = (pattern: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`, "i")

/** The declaration that covers a finding, if any. Expired ones are returned as expired so the finding can say so. */
export function declaredFor(owner: string, what: string, intents: Intent[], now = Date.now()): Declared | undefined {
  for (const intent of intents) {
    if (!glob(intent.match).test(owner)) continue
    if (intent.what && !what.toLowerCase().includes(intent.what.toLowerCase())) continue
    return { intent, expired: Date.parse(intent.until) + 86_400_000 <= now }
  }
  return undefined
}
