import type { Plugin } from "@nami/plugin"
import { readOnlyVerdict } from "../tool/_shared/autopilot"
import { redactSecrets } from "../tool/_shared/store/embed"

// Every task ends with a summary the model writes (Problems found / What was done / Why it happened / What is left). A model can describe its
// own work wrongly, so under it this adds one line of what the tool record shows, counted by code: how many calls, how many were reads, how many
// were brain records, and ONLY the commands that really change something. "Could not prove it is a read" is not "changed something": a compound
// `kubectl get ...; kubectl get ...` is a read, so it is counted as one and never listed.
type Tally = { calls: number; reads: number; records: number; changes: string[]; skills: Set<string>; handed: string[]; sub: number }
const tallies = new Map<string, Tally>()
// a specialist's own summary closes its tally before the task call that ran it returns to the parent: the finished count waits here for the parent to take it
const finished = new Map<string, Tally>()
// who answered: the agent of the person's last message in the session (the hook already carries it, so the plugin API does not change)
const agents = new Map<string, string>()

// the verbs that change a cluster, a release, infrastructure or a repository; checked per command segment, so `grep apply` is not a change
const CHANGING = [
  /\bkubectl\b[^|;&]*\b(apply|delete|patch|scale|replace|create|label|annotate|drain|cordon|uncordon|taint|edit|set|run|expose|autoscale)\b/,
  /\bkubectl\b[^|;&]*\brollout\s+(undo|restart|pause|resume)\b/,
  /\bhelm\b[^|;&]*\b(install|upgrade|uninstall|rollback|delete)\b/,
  /\b(terraform|tofu|terragrunt)\b[^|;&]*\b(apply|destroy|import|taint|state\s+(rm|mv))\b/,
  /\bdocker\b[^|;&]*\b(rm|rmi|kill|stop|restart|prune|run|compose\s+(up|down))\b/,
  /\bgit\b[^|;&]*\b(push|commit|reset|checkout|merge|rebase|clean)\b/,
  /\b(rm|mv|cp|chmod|chown|tee|sed\s+-i|sysctl\s+-w)\b/,
  /(^|[^<>=!])>{1,2}\s*(?!\/dev\/(null|stderr|stdout)\b|&)[\w./~$]/, // a redirect into a file (2>/dev/null and 2>&1 write nothing)
]
const isChange = (command: string) => command.split(/\s*(?:\|\||&&|;|\|)\s*/).some((segment) => CHANGING.some((re) => re.test(segment)))

function tally(sessionID: string): Tally {
  let t = tallies.get(sessionID)
  if (!t) {
    t = { calls: 0, reads: 0, records: 0, changes: [], skills: new Set(), handed: [], sub: 0 }
    tallies.set(sessionID, t)
    if (tallies.size > 100) tallies.delete(tallies.keys().next().value!)
  }
  return t
}

// only the agents that hand work on are told how much they handed on: for a specialist doing its own job, "no specialist called" is not news
const handoff = (handed: string[], who?: string, sub = 0) => (handed.length ? ` · handed to ${[...new Set(handed)].map(label).join(", ")}${sub ? ` (${sub} calls of their own)` : ""}` : /^(chat|cloud god)$/i.test(who ?? "") ? " · no specialist called" : "")

const label = (name: string) => ({ sre: "SRE", finops: "FinOps", mlops: "MLOps", devops: "DevOps" })[name.toLowerCase() as "sre"] ?? name

export const SummaryGuard: Plugin = async () => ({
  "chat.message": async (input, output) => {
    // the message agent first: a router plugin may have changed it after the one the person selected
    const agent = (output.message as { agent?: string } | undefined)?.agent ?? input.agent
    if (agent) {
      agents.set(input.sessionID, agent)
      if (agents.size > 100) agents.delete(agents.keys().next().value!)
    }
  },
  "tool.execute.after": async (input, output) => {
    const t = tally(input.sessionID)
    t.calls++
    if (input.tool === "brain" || input.tool === "log-case" || input.tool === "log-incident") t.records++
    else if (input.tool === "task") {
      const agent = String((input.args as { subagent_type?: string } | undefined)?.subagent_type ?? "agent")
      t.handed.push(agent)
      // what the specialist did is the parent's work too: its calls are counted, and a change it made is listed under its name
      const childID = (output as { metadata?: { sessionId?: string } } | undefined)?.metadata?.sessionId
      const child = childID ? (tallies.get(childID) ?? finished.get(childID)) : undefined
      if (childID && child) {
        t.sub += child.calls
        for (const change of child.changes) t.changes.push(`[${label(agent)}] ${change}`)
        tallies.delete(childID)
        finished.delete(childID)
      }
    }
    else if (input.tool === "skill") t.skills.add(String((input.args as { name?: string } | undefined)?.name ?? "skill"))
    else if (input.tool === "bash") {
      const command = String((input.args as { command?: string } | undefined)?.command ?? "")
      if (command && isChange(command)) t.changes.push(redactSecrets(command).replace(/\s+/g, " ").slice(0, 160))
      else t.reads++
    } else t.reads++
    t.changes = t.changes.slice(-30)
  },
  "experimental.text.complete": async (input, output) => {
    if (!/what was done|що\s+(було\s+)?зроблено|що\s+я\s+зробив/i.test(output.text)) return
    // a model that has seen this line in an earlier answer writes its own copy, with its own numbers: only the one counted by code is real
    output.text = output.text.replace(/(?:^|\n)(?:---\n)?Recorded by code:[^\n]*(?:\n- [^\n]*)*/g, "").trimEnd()
    const t = tallies.get(input.sessionID)
    if (!t?.calls) return
    const changed = t.changes.length ? `${t.changes.length} change${t.changes.length === 1 ? "" : "s"}` : "no changes"
    const who = agents.get(input.sessionID)
    let line = `\n\n---\nRecorded by code: ${who ? `${label(who)} · ` : ""}${t.calls} tool calls · ${t.reads} reads · ${t.records} brain records · ${changed}${handoff(t.handed, who, t.sub)}`
    if (t.changes.length) line += `\n${t.changes.map((c) => `- ${c}`).join("\n")}`
    output.text += line
    finished.set(input.sessionID, t)
    if (finished.size > 100) finished.delete(finished.keys().next().value!)
    tallies.delete(input.sessionID)
  },
})
