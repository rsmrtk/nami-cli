// "Time is evidence": when something broke, the first question is what changed at that minute. The objects know: managedFields names the manager that last wrote each field and when
// (`kubectl`, `kubectl-set`, a custom field manager, a controller). Read with `--show-managed-fields`, it answers "who touched what in the last hours" with no model and no guessing.
// Status updates by the controllers are the cluster talking to itself and are left out; what is left is a person, a pipeline or a script.
type Obj = Record<string, any>

export type Change = { object: string; manager: string; operation: string; at: string; agoMinutes: number }

const CONTROLLERS = /^(kube-controller-manager|kube-scheduler|kubelet|k3s|cloud-controller-manager|node-controller|horizontal-pod-autoscaler|endpoint-controller|endpointslice-controller)/
const WORKLOADS = new Set(["Deployment", "StatefulSet", "DaemonSet", "CronJob", "ConfigMap", "Secret", "Service", "PersistentVolumeClaim", "HorizontalPodAutoscaler", "Ingress", "Pod", "Job", "ResourceQuota", "NetworkPolicy"])

/** Recent writes by a person or a pipeline, newest first, one per object and manager. */
export function recentChanges(items: Obj[], now: number, windowMinutes = 360, limit = 10): Change[] {
  const out = new Map<string, Change>()
  for (const o of items) {
    if (!WORKLOADS.has(String(o.kind))) continue
    // a Pod made by a controller is the controller's work: its owner carries the change
    if (o.kind === "Pod" && (o.metadata?.ownerReferences ?? []).length) continue
    for (const f of o.metadata?.managedFields ?? []) {
      if (!f.time || !f.manager || CONTROLLERS.test(f.manager) || f.subresource === "status") continue
      const ago = (now - Date.parse(f.time)) / 60_000
      if (!(ago >= 0) || ago > windowMinutes) continue
      const object = `${o.kind}/${o.metadata?.name}`
      const key = `${object}|${f.manager}`
      const had = out.get(key)
      if (!had || ago < had.agoMinutes) out.set(key, { object, manager: String(f.manager), operation: String(f.operation ?? "Update"), at: String(f.time), agoMinutes: Math.round(ago) })
    }
  }
  return [...out.values()].toSorted((a, b) => a.agoMinutes - b.agoMinutes).slice(0, limit)
}

const age = (minutes: number) => (minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`)

export function renderChanges(changes: Change[], windowMinutes = 360): string {
  if (!changes.length) return `RECENT CHANGES (last ${windowMinutes / 60} h, by a person or a pipeline): none recorded`
  const rows = changes.map((c) => `- ${c.object}: ${c.manager} (${c.operation}) ${age(c.agoMinutes)}`)
  return `RECENT CHANGES (last ${windowMinutes / 60} h, by a person or a pipeline, newest first; managedFields):\n${rows.join("\n")}\nA problem that started at one of these times is a candidate trigger, not a proven one: compare with when the symptom began.`
}
