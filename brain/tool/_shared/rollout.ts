import { runsClusterTool } from "./kube-context"

// How a `rollout undo` and a `rollout history` are read out of a shell statement, shared by the undo guard and its tests. See plugin/undo-guard.ts for why.
const KINDS = new Set(["deploy", "deployment", "deployments", "deployments.apps", "sts", "statefulset", "statefulsets", "ds", "daemonset", "daemonsets"])
const WITH_VALUE = /^(-n|--namespace|--context|--cluster|--user|--kubeconfig|--to-revision|--server|-s|--request-timeout|-l|--selector|--field-manager)$/
/** The words of an argument list with the flags and their values taken out: `-n demo deployment/x --to-revision=2` -> ["deployment/x"]. */
function words(rest: string): string[] {
  const tokens = rest.trim().split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!.replace(/^['"]+|['"]+$/g, "")
    if (t.startsWith("-")) {
      if (WITH_VALUE.test(t)) i++ // its value is the next token
      continue
    }
    out.push(t)
  }
  return out
}

/** `deployment/x` or `deployment x` or `x`: the name of the workload. */
function workload(w: string[]): string | undefined {
  const first = w[0]
  if (!first) return undefined
  if (first.includes("/")) return first.split("/").pop()!
  if (KINDS.has(first.toLowerCase()) && w[1]) return w[1]
  return first
}

/** The workloads a statement rolls back: `rollout undo` followed by flags and `deployment/x` or `deployment x`. */
export function undone(statement: string): string[] {
  if (!runsClusterTool(statement)) return []
  const m = /\brollout\s+undo\b(.*)$/s.exec(statement)
  const name = m ? workload(words(m[1]!)) : undefined
  return name ? [name] : []
}

/** The workloads whose revisions this statement reads: a rollout history, or a listing of ReplicaSets (which shows every workload's revisions). */
export function lookedAt(statement: string): string[] {
  if (!runsClusterTool(statement)) return []
  const h = /\brollout\s+history\b(.*)$/s.exec(statement)
  if (h) {
    const name = workload(words(h[1]!))
    return name ? [name] : []
  }
  return /\b(?:get|describe)\s+(?:rs|replicasets?)\b/.test(statement) ? ["*"] : []
}
