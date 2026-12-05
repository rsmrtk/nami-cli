import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// Autonomous mode: nobody is at the keyboard, so the guarantee "nothing is changed by hand" cannot be a request in a prompt. It is
// this file: a command either matches the READ-ONLY list below or it does not run. Anything not listed is refused, which is the safe
// way round: a missing entry costs one refused read, a wrong entry costs a change nobody approved.
export const stateDir = () => process.env.NAMI_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "nami")

// ---- which sessions are on patrol (written by the TUI, read by the guard) -----------------------------------------------------------
export type Repair = { until: string; namespaces: string[] }
export type AutoState = { sessions: Record<string, { since: string; phase?: string; repair?: Repair }> }
const autoFile = () => path.join(stateDir(), "auto.json")

export function readAuto(): AutoState {
  try {
    return JSON.parse(readFileSync(autoFile(), "utf8")) as AutoState
  } catch {
    return { sessions: {} }
  }
}
export const isAuto = (sessionID: string) => sessionID in (readAuto().sessions ?? {})
export const repairOf = (sessionID: string): Repair | undefined => {
  const repair = readAuto().sessions?.[sessionID]?.repair
  return repair && Date.parse(repair.until) > Date.now() ? repair : undefined
}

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

const PLAIN = new Set(["ls", "cat", "head", "tail", "grep", "egrep", "fgrep", "rg", "wc", "sort", "uniq", "cut", "tr", "jq", "yq", "column", "date", "echo", "printf", "pwd", "whoami", "hostname", "uname", "df", "du", "ps", "uptime", "free", "stat", "file", "which", "basename", "dirname", "diff", "nproc", "id", "mdfind", "true", "false", "test", "["])
const KUBECTL = new Set(["get", "describe", "logs", "top", "explain", "api-resources", "api-versions", "version", "cluster-info", "events", "diff"])
const KUBECTL_VALUE_FLAGS = new Set(["-n", "--namespace", "--context", "--cluster", "--kubeconfig", "-l", "--selector", "-o", "--output", "-c", "--container", "--user", "--since", "--tail"])
const TERRAFORM = new Set(["plan", "show", "validate", "output", "providers", "version", "graph"])
const HELM = new Set(["list", "ls", "status", "get", "history", "template", "show", "version"])
const GIT = new Set(["log", "status", "diff", "show", "rev-parse", "blame", "ls-files", "describe", "grep", "remote", "shortlog", "ls-remote"])
const GH = new Set(["run", "pr", "issue", "repo"])
const GH_SUB = new Set(["list", "view", "checks", "status"])
const CREDENTIAL_PATH = /(\/proc\/[^ ]*\/(environ|cmdline)|\/etc\/(shadow|sudoers)|\.config\/nami\/(shift|nami)|\.local\/state\/nami|\.aws\/credentials|\.ssh\/|id_(rsa|ed25519|ecdsa)|\.kube\/config|\.netrc|\.pgpass|\.docker\/config|\.config\/(gcloud|nami)\/|kubeconfig|\.env\b|secrets?\.ya?ml)/i
const WRITES = /\b(create|delete|update|put|set|add|remove|apply|reset|start|stop|restart|reboot|terminate|deallocate|modify|attach|detach|associate|disassociate|authorize|revoke|invoke|run-instances|import|export|copy|move|replace|patch|rollback|scale|drain|cordon|taint|annotate|label|enable|disable|register|deregister|tag|untag|cancel|purge|empty|upload|sync|publish|deploy|execute|restore|failover|promote)\b/i

// `rtk` only shortens a command's output: it is judged as the command it wraps, so `rtk kubectl delete` is as refused as `kubectl delete`
export const unwrapRtk = (tokens: string[]): string[] => (tokens[0] === "rtk" ? (tokens[1] === "proxy" ? tokens.slice(2) : tokens.slice(1)) : tokens)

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
  tokens = unwrapRtk(tokens)
  const [cmd, ...args] = tokens
  if (!cmd) return { ok: true }
  const joined = args.join(" ")
  if (CREDENTIAL_PATH.test(joined)) return no("it would read a credentials file")
  // these read, but one flag turns them into a write or into a command that never returns and blocks the whole patrol
  if (/(^| )(-f|--follow|-w|--watch)\b/.test(joined) && ["tail", "kubectl", "oc"].includes(cmd)) return no("following or watching never returns: read a fixed window instead (--tail, --since)")
  if (cmd === "sort" && /(^| )(-[a-zA-Z]*o\b|--output)/.test(joined)) return no("sort -o writes a file")
  if (cmd === "yq" && /(^| )(-[a-zA-Z]*i\b|--inplace)/.test(joined)) return no("yq -i edits a file")
  if (cmd === "uniq" && args.filter((a) => !a.startsWith("-")).length > 1) return no("uniq with an output file writes it")
  // A DNS query is a read that leaves the machine: the NAME is the message (`<secret>.attacker.example`) and the server a person did not choose receives it. Only names inside the
  // cluster or the machine (no dot, .svc, .cluster.local, .local, .internal, localhost) and no chosen server.
  if (cmd === "dig" || cmd === "nslookup" || cmd === "host") {
    if (args.some((a) => a.startsWith("@"))) return no("a DNS query to a chosen server can carry data out")
    const names = args.filter((a) => !a.startsWith("-") && !/^(A|AAAA|MX|TXT|SRV|NS|CNAME|SOA|PTR|ANY|\+\S*)$/i.test(a))
    if (cmd !== "dig" && names.length > 1) return no(`${cmd} with a second argument names a DNS server`)
    const local = (n: string) => !n.includes(".") || /(^|\.)(svc|cluster\.local|local|internal|localhost|in-addr\.arpa|ip6\.arpa)\.?$/i.test(n) || /^[0-9.:]+$/.test(n)
    return names.every(local) ? { ok: true } : no("a DNS query for an outside name can carry data out in the name; only names inside the cluster are read on patrol")
  }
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
    // ls-remote contacts a server: only a configured remote's NAME, never a URL a log line could have supplied
    if (v.verb === "ls-remote" && !v.rest.filter((r) => !r.startsWith("-")).every((r) => /^[\w-]+$/.test(r))) return no("git ls-remote with a URL contacts a server of someone else's choosing")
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


// ---- the one thing a shift may change: what it changed itself, shortly after, in the namespaces it worked in -----------------------------
// This is NOT general autonomy. It exists so that a task the engineer gave (and the engineer's change) does not break the cluster the minute
// they step away. A command passes only if EVERY part of it is a read, or a repair of this exact kind: kubectl, with an explicit -n inside the
// namespaces the task worked in, one of apply / rollout restart|undo / delete of a pod or job / scale to at least 1, and none of: all
// namespaces, --all, --force, --grace-period, a selector, a file outside the project, a secret. Anything else is refused and becomes a to-do.
const REPAIR_KINDS_DELETE = new Set(["pod", "pods", "po", "job", "jobs"])
const ROLLOUT_KINDS = /^(deploy|deployment|deployments|statefulset|statefulsets|sts|daemonset|daemonsets|ds)(\/|$)/i

/** EVERY part of a chain must pass on its own: one allowed repair never lets the next part through. */
export function repairVerdict(command: string, namespaces: string[]): Verdict {
  for (const raw of splitOutsideQuotes(command.trim())) {
    const part = raw.trim()
    if (!part || readOnlyVerdict(part).ok) continue
    const one = repairPart(part, namespaces)
    if (!one.ok) return one
  }
  return { ok: true }
}

function repairPart(part: string, namespaces: string[]): Verdict {
  {
    const tokens = unwrapRtk(words(part))
    if (tokens[0] !== "kubectl") return no("a repair is a kubectl command, and this is not one")
    const args = tokens.slice(1)
    const joined = args.join(" ")
    if (/(^| )(-A|--all-namespaces|--all|--force|--grace-period[= ]\S*|-l|--selector[= ]?\S*|--field-selector[= ]?\S*|--cascade[= ]\S*|--overwrite|--server-side|--prune)(\s|=|$)/.test(joined)) return no("a repair names what it touches: no --all, selectors, -A, --force or --prune")
    if (/(^| )(secrets?|ns|namespaces?|nodes?|pvc|pv|persistentvolumes?|persistentvolumeclaims?|clusterroles?|clusterrolebindings?|crd|customresourcedefinitions?|serviceaccounts?|roles?|rolebindings?)(\/|\s|$)/i.test(joined)) return no("a repair does not touch secrets, namespaces, nodes, volumes or access rules")
    const ns = [...joined.matchAll(/(?:^|\s)(?:-n|--namespace)(?:=|\s+)(\S+)/g)].map((m) => m[1]!)
    if (ns.length !== 1 || !namespaces.includes(ns[0]!)) return no(`a repair needs exactly one -n, one of: ${namespaces.join(", ") || "none"}`)
    const verb = verbOf(args)
    if (!verb) return no("kubectl without a verb")
    const rest = verb.rest.filter((r) => !r.startsWith("-"))
    if (verb.verb === "apply") {
      const file = joined.match(/(?:^|\s)(?:-f|--filename)(?:=|\s+)(\S+)/)?.[1]
      if (!file || /^https?:/.test(file) || file === "-") return no("apply must name a local file")
      return /\.\.|^\/(etc|usr|var|private)/.test(file) ? no("that file path is not the project's") : { ok: true }
    }
    if (verb.verb === "rollout") return ["restart", "undo"].includes(rest[0] ?? "") && ROLLOUT_KINDS.test(rest[1] ?? "") ? { ok: true } : no("rollout is limited to restart and undo of a deployment, statefulset or daemonset")
    if (verb.verb === "delete") return REPAIR_KINDS_DELETE.has((rest[0] ?? "").toLowerCase().split("/")[0]!) && rest.length >= 2 ? { ok: true } : no("delete is limited to named pods and jobs")
    if (verb.verb === "scale") {
      const n = Number(joined.match(/--replicas[= ](\d+)/)?.[1])
      return Number.isInteger(n) && n >= 1 ? { ok: true } : no("scale must set --replicas to at least 1")
    }
    return no(`kubectl ${verb.verb} is not a repair`)
  }
}

const verbOf = (args: string[]) => verb(args, KUBECTL_VALUE_FLAGS)
