import { mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { changingSegments } from "./changes"
import { redactSecrets } from "./store/embed"

// A change plan: the agent writes what it will run, what that touches and the way back; a PERSON approves it, in a terminal, once; the guard then lets exactly those commands run.
// It is the missing middle between "allowed" and "refused": a change that is neither, and needs a person's yes. Opt-in (NAMI_REQUIRE_PLAN=1): see SAFETY.md for why it is not the default.
//
// The agent can propose and read; it cannot approve. Approval is `bun brain/script/plan.ts approve <id>`, which needs a real terminal (a shell tool has none) and the id typed back, and
// the command that runs it is refused to the agent by self-guard. Nothing here makes a plan correct: it makes a change visible and attributable before it happens.
export type Plan = {
  id: string
  status: "pending" | "approved" | "rejected"
  summary: string
  commands: string[]
  touches: string
  rollback: string
  context?: string
  proposed_by: string
  proposed_at: string
  decided_by?: string
  decided_at?: string
  expires_at?: string
  used: string[]
}
export class PlanError extends Error {}

export const plansDir = (root: string) => path.join(root, ".naki", "plans")
const file = (root: string, id: string) => path.join(plansDir(root), `${id}.json`)
export const normalize = (command: string) => command.trim().replace(/\s+/g, " ")

function save(root: string, plan: Plan) {
  mkdirSync(plansDir(root), { recursive: true, mode: 0o700 })
  const tmp = file(root, plan.id) + `.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(plan, null, 2), { mode: 0o600 })
  renameSync(tmp, file(root, plan.id))
}

export function load(root: string, id: string): Plan {
  if (!/^plan-[0-9a-f]{8}$/.test(id)) throw new PlanError(`"${id}" is not a plan id (plan-xxxxxxxx)`)
  try {
    return JSON.parse(readFileSync(file(root, id), "utf8")) as Plan
  } catch {
    throw new PlanError(`no plan ${id} in this project`)
  }
}

export function list(root: string): Plan[] {
  try {
    return readdirSync(plansDir(root))
      .filter((f) => /^plan-[0-9a-f]{8}\.json$/.test(f))
      .flatMap((f) => {
        try {
          return [JSON.parse(readFileSync(path.join(plansDir(root), f), "utf8")) as Plan]
        } catch {
          return []
        }
      })
      .sort((a, b) => b.proposed_at.localeCompare(a.proposed_at))
  } catch {
    return []
  }
}

export type Proposal = { summary: string; commands: string[]; touches: string; rollback: string; context?: string }

/** An agent proposes. Every field is required: a plan with no way back, or one that does not say what it touches, is not a plan. */
export function propose(root: string, by: string, input: Proposal, now = new Date()): Plan {
  const summary = (input.summary ?? "").trim()
  const touches = (input.touches ?? "").trim()
  const rollback = (input.rollback ?? "").trim()
  const commands = (input.commands ?? []).map(normalize).filter(Boolean)
  if (summary.length < 10 || summary.length > 400) throw new PlanError("summary: 10-400 characters, what this change is for")
  if (!commands.length || commands.length > 10) throw new PlanError("commands: 1-10 exact commands, the ones that will be run")
  if (commands.some((c) => c.length > 500)) throw new PlanError("a command is longer than 500 characters: write it as a file a person can read")
  const hidden = commands.find((c) => changingSegments(c).length > 1)
  if (hidden) throw new PlanError(`one command line hides several changes (${hidden.slice(0, 80)}): propose them one per line, a person approves what they can read`)
  if (!commands.some((c) => changingSegments(c).length)) throw new PlanError("none of the commands changes anything: a read needs no plan")
  if (touches.length < 5) throw new PlanError("touches: say what the commands act on (resources, namespace, cluster)")
  if (rollback.length < 5) throw new PlanError("rollback: say how to undo it, or why it cannot be undone")
  const plan: Plan = {
    id: `plan-${randomBytes(4).toString("hex")}`,
    status: "pending",
    summary: redactSecrets(summary),
    commands: commands.map(redactSecrets),
    touches: redactSecrets(touches),
    rollback: redactSecrets(rollback),
    context: input.context,
    proposed_by: by,
    proposed_at: now.toISOString(),
    used: [],
  }
  save(root, plan)
  return plan
}

/** A person decides. The caller (the script) is responsible for making sure a person is there. */
export function decide(root: string, id: string, outcome: "approved" | "rejected", by: string, minutes = 120, now = new Date()): Plan {
  const plan = load(root, id)
  if (plan.status !== "pending") throw new PlanError(`${id} is already ${plan.status}`)
  plan.status = outcome
  plan.decided_by = by
  plan.decided_at = now.toISOString()
  if (outcome === "approved") plan.expires_at = new Date(now.getTime() + Math.min(Math.max(minutes, 1), 24 * 60) * 60_000).toISOString()
  save(root, plan)
  return plan
}

/** What a command line needs: every part of it that changes something must be a command of an approved, unexpired plan that has not run it yet. Returns what is missing. */
export function unapproved(root: string, command: string, now = new Date()): string[] {
  const parts = changingSegments(command).map(normalize)
  if (!parts.length) return []
  const live = list(root).filter((p) => p.status === "approved" && p.expires_at && Date.parse(p.expires_at) > now.getTime())
  const taken = new Set<string>()
  return parts.filter((part) => {
    const plan = live.find((p) => p.commands.some((c) => c === part && !p.used.includes(c) && !taken.has(`${p.id}:${c}`)))
    if (plan) taken.add(`${plan.id}:${part}`)
    return !plan
  })
}

/** Marks the commands of this line as run, so one approval does not become a licence to repeat. */
export function consume(root: string, command: string, now = new Date()) {
  const parts = changingSegments(command).map(normalize)
  for (const plan of list(root).filter((p) => p.status === "approved" && p.expires_at && Date.parse(p.expires_at) > now.getTime())) {
    let touched = false
    for (const part of parts) if (plan.commands.includes(part) && !plan.used.includes(part)) (plan.used.push(part), (touched = true))
    if (touched) save(root, plan)
  }
}

export function render(plan: Plan): string {
  return [
    `${plan.id} [${plan.status}] proposed by ${plan.proposed_by} at ${plan.proposed_at}`,
    `  what: ${plan.summary}`,
    `  touches: ${plan.touches}`,
    `  way back: ${plan.rollback}`,
    ...(plan.context ? [`  context: ${plan.context}`] : []),
    `  commands:`,
    ...plan.commands.map((c) => `    ${plan.used.includes(c) ? "[run] " : ""}${c}`),
    ...(plan.decided_by ? [`  ${plan.status} by ${plan.decided_by} at ${plan.decided_at}${plan.expires_at ? `, valid until ${plan.expires_at}` : ""}`] : []),
  ].join("\n")
}
