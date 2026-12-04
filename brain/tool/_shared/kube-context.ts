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

const EXPLICIT = /(?:^|\s)--(?:kube-)?context(?:\s*=\s*|\s+)\S+/
// commands that read no cluster: they work on the kubeconfig or the client itself
const NO_CLUSTER = /\bkubectl\s+(?:-\S+\s+)*(config|version\s+--client|completion|plugin|help|options|api-versions\s+--client)\b/

// Words that run the NEXT command: `sudo kubectl ...`, `timeout 10 kubectl ...`, `bash -c 'kubectl ...'`, `xargs kubectl ...`, `if kubectl ...`. Anything else in front (`echo`, `grep`, `which`, `git commit -m`)
// only MENTIONS kubectl. The first version looked only at the start of a segment and a third of the ways to write a command went through it: a full path, bash -c, watch, xargs, $( ), backticks, sudo.
const WRAPPERS = new Set(["sudo", "doas", "env", "time", "timeout", "nohup", "nice", "ionice", "stdbuf", "command", "exec", "builtin", "watch", "xargs", "rtk", "proxy", "eval", "then", "do", "else", "elif", "if", "while", "until", "!", "bash", "sh", "zsh", "dash", "ksh"])
const stripQuotes = (token: string) => token.replace(/^['"`]+|['"`]+$/g, "")
const basename = (token: string) => stripQuotes(token).split("/").pop() ?? ""
const isClusterTool = (token: string) => /^(kubectl|helm)$/.test(basename(token))

/** True when this segment RUNS kubectl or helm (directly, by path, or through a wrapper). */
export function runsClusterTool(segment: string): boolean {
  const tokens = segment.trim().split(/\s+/).filter(Boolean)
  let i = 0
  while (i < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[i]!)) i++
  const first = tokens[i]
  if (!first) return false
  if (isClusterTool(first)) return true
  if (!WRAPPERS.has(basename(first))) return false
  return tokens.slice(i + 1).some(isClusterTool)
}

/**
 * The commands in a shell line, one string each: cut at ; && || | & newline, at ( ) and { } that start or end a group, and with $( ) and backticks (also inside double quotes) lifted out as commands
 * of their own. Quotes are respected: a `>` or `{` or `(` inside 'single quotes' is text (a jsonpath filter `?(@.name=="x")` must not split `--context` away from its kubectl). What a shell
 * wrapper is given in quotes (`bash -c '...'`, `watch '...'`, `eval "..."`) is parsed again, because that text runs.
 */
export function commandsIn(line: string, depth = 0): string[] {
  if (depth > 4) return [line]
  const out: string[] = []
  let current = ""
  let quote = ""
  const push = () => {
    if (current.trim()) out.push(current.trim())
    current = ""
  }
  const closing = (from: number, open: string, close: string) => {
    let level = 1
    for (let j = from; j < line.length; j++) {
      if (line[j] === open) level++
      else if (line[j] === close && --level === 0) return j
    }
    return line.length
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === "\\" && quote !== "'") {
      current += c + (line[i + 1] ?? "")
      i++
      continue
    }
    if (quote === "'") {
      current += c
      if (c === "'") quote = ""
      continue
    }
    if (c === "$" && line[i + 1] === "(") {
      const end = closing(i + 2, "(", ")")
      out.push(...commandsIn(line.slice(i + 2, end), depth + 1))
      current += " "
      i = end
      continue
    }
    if (c === "`") {
      const end = line.indexOf("`", i + 1) === -1 ? line.length : line.indexOf("`", i + 1)
      out.push(...commandsIn(line.slice(i + 1, end), depth + 1))
      current += " "
      i = end
      continue
    }
    if (quote === '"') {
      current += c
      if (c === '"') quote = ""
      continue
    }
    if (c === "'" || c === '"') {
      // a quote that is never closed is not a quote: taking it as one would swallow the rest of the line, `kubectl` included (`"; kubectl get pods`)
      if (line.indexOf(c, i + 1) === -1) {
        current += c
        continue
      }
      quote = c
      current += c
      continue
    }
    if (c === ";" || c === "\n" || c === "|" || c === "&" || c === "(" || c === ")") {
      push()
      continue
    }
    // a { or } is a group only when it stands alone (`{ cmd; }`); `${VAR}` and `{.items}` are text
    if ((c === "{" || c === "}") && /\s/.test(line[i - 1] ?? " ") && /\s|;|$/.test(line[i + 1] ?? " ")) {
      push()
      continue
    }
    current += c
  }
  push()
  // what a shell wrapper runs is in its quoted argument
  for (const statement of [...out]) {
    const first = statement.split(/\s+/).find((t) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) ?? ""
    if (!WRAPPERS.has(basename(first))) continue
    for (const m of statement.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g)) out.push(...commandsIn(m[1] ?? m[2] ?? "", depth + 1))
  }
  return out
}

/** Which commands of a shell line talk to a cluster with no context named. */
export function implicitClusterCommands(command: string): string[] {
  return commandsIn(command).filter((statement) => runsClusterTool(statement) && !NO_CLUSTER.test(statement) && !EXPLICIT.test(statement))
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
