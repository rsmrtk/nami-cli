import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// A kubectl command with no --context goes to whichever context is current, and the current one can be a production cluster while the task names another (a shift on
// kind-hm-demo with the shell sitting on an EKS cluster). Every agent so far has remembered to write --context, and one forgotten flag is a command on the wrong cluster. This
// makes the flag mandatory exactly there: when the current context looks protected, a cluster command that does not name its context is refused. Naming it (even naming the
// protected one) is a decision and passes.
const DEFAULT_PROTECTED = [/prod/i, /^arn:aws:/i, /^gke_/i, /^aks-/i]

export function protectedContexts(): RegExp[] {
  const fromEnv = process.env.NAMI_PROTECTED_CONTEXTS
  let list: unknown = fromEnv !== undefined ? fromEnv.split(",").map((x) => x.trim()).filter(Boolean) : undefined
  if (list === undefined) {
    try {
      list = (JSON.parse(readFileSync(path.join(process.env.NAKI_HOME ?? path.join(homedir(), ".naki"), "config.json"), "utf8")) as { protected_contexts?: unknown }).protected_contexts
    } catch {}
  }
  if (!Array.isArray(list)) return DEFAULT_PROTECTED
  return list.flatMap((item) => {
    try {
      return typeof item === "string" && item ? [new RegExp(item, "i")] : []
    } catch {
      return []
    }
  }) // an empty list switches the guard off on purpose
}

let cached: { at: number; name: string | undefined } | undefined
export function currentContext(): string | undefined {
  if (cached && Date.now() - cached.at < 5_000) return cached.name
  let name: string | undefined
  try {
    name = execFileSync("kubectl", ["config", "current-context"], { timeout: 4_000, stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || undefined
  } catch {}
  cached = { at: Date.now(), name }
  return name
}

// the segment RUNS kubectl or helm (after an env assignment, rtk, sudo...): `which kubectl`, `grep kubectl notes.md` and a commit message that says kubectl do not
const RUNS_CLUSTER_TOOL = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*(?:(?:rtk(?:\s+proxy)?|sudo|time|command|exec|nice)\s+)*(?:kubectl|helm)\b/
const EXPLICIT = /(?:^|\s)--(?:kube-)?context(?:\s*=\s*|\s+)\S+/
// commands that read no cluster: they work on the kubeconfig or the client itself
const NO_CLUSTER = /\bkubectl\s+(?:-\S+\s+)*(config|version\s+--client|completion|plugin|help|options|api-versions\s+--client)\b/

/** Which segments of a shell line talk to a cluster with no context named. */
export function implicitClusterCommands(command: string): string[] {
  return command
    .split(/\s*(?:\|\||&&|;|\|)\s*/)
    .filter((segment) => RUNS_CLUSTER_TOOL.test(segment) && !NO_CLUSTER.test(segment) && !EXPLICIT.test(segment))
}

export function refusal(context: string): string {
  return `the current kubectl context is "${context}", which looks like a production cluster, and this command does not say which cluster it means. Add --context <name> for the cluster the task is about (for a tool, its context argument). Do not read "${context}" unless the task is about it; if it is, name it explicitly.`
}

/** The refusal text for a shell command, or undefined when it may run. `current` is injectable so a test needs no cluster. */
export function contextVerdict(command: string, current: () => string | undefined = currentContext, patterns = protectedContexts()): string | undefined {
  if (process.env.NAMI_ALLOW_IMPLICIT_CONTEXT === "1" || !patterns.length) return undefined
  if (!implicitClusterCommands(command).length) return undefined
  const context = current()
  return context && patterns.some((re) => re.test(context)) ? refusal(context) : undefined
}

/** The same for a tool that takes a `context` argument of its own. */
export function toolContextVerdict(contextArg: unknown, current: () => string | undefined = currentContext, patterns = protectedContexts()): string | undefined {
  if (process.env.NAMI_ALLOW_IMPLICIT_CONTEXT === "1" || !patterns.length) return undefined
  if (typeof contextArg === "string" && contextArg.trim()) return undefined
  const context = current()
  return context && patterns.some((re) => re.test(context)) ? refusal(context) : undefined
}
