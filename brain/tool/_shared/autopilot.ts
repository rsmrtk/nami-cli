import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// Autonomous mode: nobody is at the keyboard, so the guarantee "nothing is changed by hand" cannot be a request in a prompt. It is
// this file: a command either matches the READ-ONLY list below or it does not run. Anything not listed is refused, which is the safe
// way round: a missing entry costs one refused read, a wrong entry costs a change nobody approved.
export const stateDir = () => process.env.NAMI_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "nami")

// ---- which sessions are on patrol (written by the TUI, read by the guard) -----------------------------------------------------------
export type AutoState = { sessions: Record<string, { since: string; phase?: string }> }
const autoFile = () => path.join(stateDir(), "auto.json")

export function readAuto(): AutoState {
  try {
    return JSON.parse(readFileSync(autoFile(), "utf8")) as AutoState
  } catch {
    return { sessions: {} }
  }
}
export const isAuto = (sessionID: string) => sessionID in (readAuto().sessions ?? {})

export function writeAuto(state: AutoState) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
  const tmp = autoFile() + `.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 })
  renameSync(tmp, autoFile()) // atomic: the guard never reads half a file
}

// ---- tools that never run on patrol ---------------------------------------------------------------------------------------------------
export const DENIED_TOOLS: Record<string, string> = {
  write: "files are not changed on patrol",
  edit: "files are not changed on patrol",
  multiedit: "files are not changed on patrol",
  apply_patch: "files are not changed on patrol",
  patch: "files are not changed on patrol",
  "setup-data-source": "it changes configuration",
  task: "a sub-agent session would not be on patrol; switch agents instead",
  webfetch: "an unattended session does not fetch pages (prompt injection and egress)",
  websearch: "an unattended session does not search the web",
  question: "nobody is here to answer: write it as a to-do for a human instead",
}

// ---- shell: read-only commands only ---------------------------------------------------------------------------------------------------
export type Verdict = { ok: true } | { ok: false; reason: string }
const no = (reason: string): Verdict => ({ ok: false, reason })

const PLAIN = new Set(["ls", "cat", "head", "tail", "grep", "egrep", "fgrep", "rg", "wc", "sort", "uniq", "cut", "tr", "jq", "yq", "column", "date", "echo", "printf", "pwd", "whoami", "hostname", "uname", "df", "du", "ps", "uptime", "free", "stat", "file", "which", "basename", "dirname", "diff", "dig", "nslookup", "host", "nproc", "id", "true", "false", "test", "["])
const KUBECTL = new Set(["get", "describe", "logs", "top", "explain", "api-resources", "api-versions", "version", "cluster-info", "events", "diff"])
const KUBECTL_VALUE_FLAGS = new Set(["-n", "--namespace", "--context", "--cluster", "--kubeconfig", "-l", "--selector", "-o", "--output", "-c", "--container", "--user", "--since", "--tail"])
const TERRAFORM = new Set(["plan", "show", "validate", "output", "providers", "version", "graph"])
const HELM = new Set(["list", "ls", "status", "get", "history", "template", "show", "version"])
const GIT = new Set(["log", "status", "diff", "show", "rev-parse", "blame", "ls-files", "describe", "grep", "remote", "shortlog", "ls-remote"])
const GH = new Set(["run", "pr", "issue", "repo"])
const GH_SUB = new Set(["list", "view", "checks", "status"])
const CREDENTIAL_PATH = /(\/proc\/[^ ]*\/(environ|cmdline)|\/etc\/(shadow|sudoers)|\.config\/nami\/(shift|nami)|\.local\/state\/nami|\.aws\/credentials|\.ssh\/|id_(rsa|ed25519|ecdsa)|\.kube\/config|\.netrc|\.pgpass|\.docker\/config|\.config\/(gcloud|nami)\/|kubeconfig|\.env\b|secrets?\.ya?ml)/i
const WRITES = /\b(create|delete|update|put|set|add|remove|apply|reset|start|stop|restart|reboot|terminate|deallocate|modify|attach|detach|associate|disassociate|authorize|revoke|invoke|run-instances|import|export|copy|move|replace|patch|rollback|scale|drain|cordon|taint|annotate|label|enable|disable|register|deregister|tag|untag|cancel|purge|empty|upload|sync|publish|deploy|execute|restore|failover|promote)\b/i

const words = (segment: string) => segment.match(/"[^"]*"|'[^']*'|\S+/g)?.map((w) => w.replace(/^["']|["']$/g, "")) ?? []

function verb(tokens: string[], valueFlags: Set<string>): { verb: string; rest: string[] } | undefined {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if (t.startsWith("-")) {
      if (valueFlags.has(t) && !t.includes("=")) i++
      continue
    }
    return { verb: t, rest: tokens.slice(i + 1) }
  }
}

function segmentVerdict(segment: string): Verdict {
  let tokens = words(segment)
  while (tokens[0] && /^[A-Za-z_][A-Za-z_0-9]*=/.test(tokens[0])) tokens = tokens.slice(1) // VAR=value cmd
  const [cmd, ...args] = tokens
  if (!cmd) return { ok: true }
  const joined = args.join(" ")
  if (CREDENTIAL_PATH.test(joined)) return no("it would read a credentials file")
  // these read, but one flag turns them into a write or into a command that never returns and blocks the whole patrol
  if (/(^| )(-f|--follow|-w|--watch)\b/.test(joined) && ["tail", "kubectl", "oc"].includes(cmd)) return no("following or watching never returns: read a fixed window instead (--tail, --since)")
  if (cmd === "sort" && /(^| )(-[a-zA-Z]*o\b|--output)/.test(joined)) return no("sort -o writes a file")
  if (cmd === "yq" && /(^| )(-[a-zA-Z]*i\b|--inplace)/.test(joined)) return no("yq -i edits a file")
  if (cmd === "uniq" && args.filter((a) => !a.startsWith("-")).length > 1) return no("uniq with an output file writes it")
  if (PLAIN.has(cmd)) return { ok: true }
  if (cmd === "find") return /(^| )-(exec|execdir|ok|okdir|delete|fprint|fprintf|fls)\b/.test(joined) ? no("find with an action can change files") : { ok: true }
  if (cmd === "sed") return /(^| )-[a-zA-Z]*i/.test(joined) || /(^| )--in-place/.test(joined) ? no("sed -i edits files") : { ok: true }
  if (cmd === "kubectl" || cmd === "oc") {
    const v = verb(args, KUBECTL_VALUE_FLAGS)
    if (!v) return no("kubectl without a verb")
    if (v.verb === "config") return ["view", "current-context", "get-contexts"].includes(v.rest.find((r) => !r.startsWith("-")) ?? "") ? { ok: true } : no("kubectl config changes the kubeconfig")
    if (v.verb === "auth") return v.rest[0] === "can-i" ? { ok: true } : no("kubectl auth is limited to can-i")
    if ((v.verb === "get" || v.verb === "describe") && /\b(secrets?)\b/i.test(joined)) return no("secrets are not read, not even described")
    return KUBECTL.has(v.verb) ? { ok: true } : no(`kubectl ${v.verb} can change the cluster or open a way in`)
  }
  if (cmd === "terraform" || cmd === "tofu") {
    const v = verb(args.filter((a) => !a.startsWith("-chdir")), new Set())
    if (!v) return no("terraform without a subcommand")
    if (v.verb === "state") return ["list", "show"].includes(v.rest[0] ?? "") ? { ok: true } : no("terraform state is limited to list and show")
    if (v.verb === "plan" && /(^| )-(out|refresh=false|lock=false)\b/.test(joined)) return no("terraform plan with -out writes a file")
    return TERRAFORM.has(v.verb) ? { ok: true } : no(`terraform ${v.verb} changes infrastructure or local state`)
  }
  if (cmd === "helm") {
    const v = verb(args, new Set(["-n", "--namespace", "--kube-context"]))
    return v && HELM.has(v.verb) ? { ok: true } : no(`helm ${v?.verb ?? ""} can change a release`)
  }
  if (cmd === "git") {
    const v = verb(args, new Set(["-C", "-c"]))
    if (!v || !GIT.has(v.verb)) return no(`git ${v?.verb ?? ""} can change the repository`)
    return v.verb === "remote" && v.rest.some((r) => ["add", "remove", "rm", "set-url", "rename"].includes(r)) ? no("git remote changes the repository") : { ok: true }
  }
  if (cmd === "gh") {
    const v = verb(args, new Set(["-R", "--repo"]))
    return v && GH.has(v.verb) && GH_SUB.has(v.rest[0] ?? "") ? { ok: true } : no("gh is limited to list, view, checks and status")
  }
  if (cmd === "aws") {
    const v = verb(args, new Set(["--profile", "--region", "--output", "--query", "--endpoint-url", "--cli-read-timeout", "--max-items", "--page-size"]))
    if (!v) return no("aws without a service")
    const action = v.rest.find((r) => !r.startsWith("-")) ?? ""
    if (v.verb === "configure") return no("aws configure reads credential settings")
    if (v.verb === "sts") return action === "get-caller-identity" ? { ok: true } : no("aws sts is limited to get-caller-identity")
    if (v.verb === "s3") return action === "ls" ? { ok: true } : no("aws s3 is limited to ls")
    if (/get-secret-value|get-password-data|get-parameters?(-by-path)?|get-object|get-login|get-authorization-token|get-session-token|get-credentials|decrypt|get-federation-token/.test(action) || /with-decryption/.test(joined)) return no("it would return a secret or a credential")
    return /^(describe|list|get|lookup|batch-get|filter|tail|head|search|simulate)(-|$)/.test(action) ? { ok: true } : no(`aws ${v.verb} ${action} is not a read`)
  }
  if (cmd === "gcloud" || cmd === "az") {
    if (/(secrets|get-credentials|print-access-token|keys|login|auth)\b/i.test(joined)) return no("it would return a secret or a credential")
    return /\b(list|describe|show|get-iam-policy|read)\b/.test(joined) && !WRITES.test(joined.replace(/\b(list|describe|show)\b/g, "")) ? { ok: true } : no(`${cmd} command is not a plain list, describe or show`)
  }
  return no(`${cmd} is not on the read-only list`)
}

/**
 * Decides one shell command line. It is split on ; && || | and newlines and EVERY part must be a known read. Redirects that write,
 * backticks, $( ) and process substitution are refused outright: they can hide a second command from the list.
 */
export function readOnlyVerdict(command: string): Verdict {
  const text = command.trim()
  if (!text) return { ok: true }
  if (/`|\$\(|<\(|>\(/.test(text)) return no("command substitution can hide a second command")
  const stripped = text.replace(/\d*>&\d+|\d*>\s*\/dev\/null|&>\s*\/dev\/null/g, "")
  if (/>/.test(stripped.replace(/(["'])(?:(?!\1).)*\1/g, '""'))) return no("a redirect writes to a file")
  for (const part of splitOutsideQuotes(text)) {
    const v = segmentVerdict(part.trim())
    if (!v.ok) return v
  }
  return { ok: true }
}

// Splits on ; && || | and newlines, but not inside quotes: `jq '.a | length'` is one command, not two.
export function splitOutsideQuotes(text: string): string[] {
  const parts: string[] = []
  let current = ""
  let quote = ""
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === quote) quote = ""
      current += c
    } else if (c === '"' || c === "'") {
      quote = c
      current += c
    } else if (c === ";" || c === "\n" || c === "|" || (c === "&" && text[i + 1] === "&")) {
      if (c === "&" || (c === "|" && text[i + 1] === "|")) i++
      parts.push(current)
      current = ""
    } else current += c
  }
  parts.push(current)
  return parts
}
