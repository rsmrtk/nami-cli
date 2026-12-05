// A sweep of one namespace in one read: what is unhealthy, by what the objects say about themselves, grouped under the workload that owns it.
//
// Borrowed from K8sGPT's analyzers (deterministic checks first, a model afterwards): an agent that has to find what is wrong in a namespace spends 15-25 tool calls listing pods, then
// describing each, then reading events, and a step costs ~17 s. The same facts are in one `kubectl get ... -o json`, and reading them is arithmetic, not reasoning. The model still
// decides what they mean; this only puts them in front of it, with the evidence field each came from and the things it did NOT look at.
//
// Everything here is judged from status, never from a name (`crash-loop` can be a healthy pod, `payments-api` a crashing one), and a restart after a clean exit is not a crash.
import { declaredFor, type Declared, type Intent } from "./intent"
import { renderChanges, type Change } from "./triage-changes"

type Obj = Record<string, any>
export type Severity = "critical" | "warning" | "info"
export type Finding = { severity: Severity; owner: string; what: string; evidence: string; hint?: string; count: number }
export type Triage = { findings: Finding[]; declared: { finding: Finding; declared: Declared }[]; changes: Change[]; healthy: string[]; requests: { owner: string; cpu: number; memory: number; replicas: number; intent?: Declared }[]; counts: Record<string, number> }

const BAD_WAITING = new Set(["ImagePullBackOff", "ErrImagePull", "CrashLoopBackOff", "CreateContainerConfigError", "CreateContainerError", "InvalidImageName", "RunContainerError", "ImageInspectError", "ErrImageNeverPull"])
const rank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 }

const name = (o: Obj) => String(o.metadata?.name ?? "?")
const kindOf = (o: Obj) => String(o.kind ?? "")
const ref = (o: Obj) => `${kindOf(o)}/${name(o)}`
const ageMs = (iso: unknown, now: number) => (typeof iso === "string" && Date.parse(iso) ? now - Date.parse(iso) : 0)
const clip = (text: string, n = 160) => (text.length > n ? `${text.slice(0, n - 1)}…` : text)

/** "400m" -> 0.4 cores, "1" -> 1, "512Mi" -> bytes. Unknown shapes are 0, never a guess. */
export function cpuCores(value: unknown): number {
  const s = String(value ?? "").trim()
  if (!s) return 0
  if (s.endsWith("m")) return Number(s.slice(0, -1)) / 1000 || 0
  return Number(s) || 0
}
export function memBytes(value: unknown): number {
  const m = /^(\d+(?:\.\d+)?)([KMGTPE]i?|m)?$/.exec(String(value ?? "").trim())
  if (!m) return 0
  const unit: Record<string, number> = { "": 1, K: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4 }
  return Number(m[1]) * (unit[m[2] ?? ""] ?? 1)
}

export function analyze(list: { items?: Obj[] }, now = Date.now(), intents: Intent[] = []): Triage {
  const items = list.items ?? []
  const by = (kind: string) => items.filter((o) => kindOf(o) === kind)
  const replicaSets = new Map(by("ReplicaSet").map((o) => [name(o), o]))
  const jobs = new Map(by("Job").map((o) => [name(o), o]))

  // the workload a pod really belongs to: Deployment (through its ReplicaSet), CronJob (through its Job), or the controller itself
  const ownerOf = (o: Obj): string => {
    const controller = (o.metadata?.ownerReferences ?? []).find((r: Obj) => r.controller) ?? (o.metadata?.ownerReferences ?? [])[0]
    if (!controller) return ref(o)
    if (controller.kind === "ReplicaSet") {
      const parent = (replicaSets.get(controller.name)?.metadata?.ownerReferences ?? [])[0]
      return parent ? `${parent.kind}/${parent.name}` : `ReplicaSet/${controller.name}`
    }
    if (controller.kind === "Job") {
      const parent = (jobs.get(controller.name)?.metadata?.ownerReferences ?? [])[0]
      return parent ? `${parent.kind}/${parent.name}` : `Job/${controller.name}`
    }
    return `${controller.kind}/${controller.name}`
  }

  const warnings = by("Event").filter((e) => e.type === "Warning")
  const eventsFor = (o: Obj) => warnings.filter((e) => e.involvedObject?.kind === kindOf(o) && e.involvedObject?.name === name(o))

  const raw: Finding[] = []
  const add = (severity: Severity, owner: string, what: string, evidence: string, hint?: string) => raw.push({ severity, owner, what, evidence: clip(evidence, 220), hint, count: 1 })
  const problemOwners = new Set<string>()

  // ---- pods: the status of every container, init containers included ------------------------------------------------------------------------------
  for (const pod of by("Pod")) {
    const owner = ownerOf(pod)
    const phase = pod.status?.phase
    if (phase === "Succeeded") continue
    if (pod.status?.reason === "Evicted") {
      add("warning", owner, "evicted", String(pod.status?.message ?? "evicted"))
      continue
    }
    if (phase === "Pending") {
      const unschedulable = (pod.status?.conditions ?? []).find((c: Obj) => c.type === "PodScheduled" && c.status === "False")
      if (unschedulable) add("critical", owner, "cannot be scheduled", `${unschedulable.reason}: ${unschedulable.message}`, "read the scheduling message: resources, taints, an unbound volume or a node selector")
    }
    const statuses = [...(pod.status?.initContainerStatuses ?? []), ...(pod.status?.containerStatuses ?? [])]
    for (const c of statuses) {
      const waiting = c.state?.waiting
      const last = c.lastState?.terminated
      if (last?.reason === "OOMKilled") {
        const limit = (pod.spec?.containers ?? []).find((x: Obj) => x.name === c.name)?.resources?.limits?.memory
        add("critical", owner, "OOMKilled", `container ${c.name} killed for memory (exit ${last.exitCode}); limit ${limit ?? "none"}; restarts ${c.restartCount ?? 0}`, "the limit is the fault, not an over-provisioning: raising it (or fixing the leak) is the fix, cutting it makes it worse")
      } else if (waiting && BAD_WAITING.has(waiting.reason)) {
        const message = String(waiting.message ?? "")
        const hint =
          /secret ".*" not found|couldn't find key|configmap ".*" not found/i.test(message) ? "an object the pod references does not exist (or lacks the key): check the name and the namespace"
          : waiting.reason === "ImagePullBackOff" || waiting.reason === "ErrImagePull" ? "the image cannot be pulled: a tag or registry that does not exist, a pull secret, or the node's network to the registry"
          : undefined
        add("critical", owner, `${waiting.reason}`, `container ${c.name}: ${message || waiting.reason}${last ? `; last exit ${last.exitCode} (${last.reason})` : ""}; restarts ${c.restartCount ?? 0}`, hint)
      } else if (waiting?.reason === "ContainerCreating" && ageMs(pod.metadata?.creationTimestamp, now) > 120_000) {
        const mount = eventsFor(pod).find((e) => e.reason === "FailedMount")
        add("critical", owner, "stuck creating", mount ? `${mount.reason}: ${mount.message}` : "ContainerCreating for more than 2 minutes", mount ? "a volume, ConfigMap or Secret the pod mounts is missing or cannot be attached" : undefined)
      } else if (last && last.exitCode !== 0 && (c.restartCount ?? 0) >= 2 && c.state?.running === undefined) {
        add("warning", owner, `restarting (${last.reason ?? "Error"})`, `container ${c.name} exit ${last.exitCode}; restarts ${c.restartCount}`)
      } else if (last && last.exitCode === 0 && (c.restartCount ?? 0) >= 1 && c.state?.running) {
        add("info", owner, "restarted after a clean exit", `container ${c.name} ended with exit 0 and started again (${last.reason}); a sleep or a short job ending, not a crash`)
      } else if (phase === "Running" && c.state?.running && c.ready === false) {
        const spec = (pod.spec?.containers ?? []).find((x: Obj) => x.name === c.name)
        const probe = spec?.readinessProbe
        const text = probe?.exec?.command ? probe.exec.command.join(" ") : probe?.httpGet ? `GET :${probe.httpGet.port}${probe.httpGet.path ?? "/"}` : probe?.tcpSocket ? `tcp :${probe.tcpSocket.port}` : "none declared"
        const file = /test\s+-[fe]\s+(\S+)/.exec(text)?.[1]
        const mounts: string[] = (spec?.volumeMounts ?? []).map((m: Obj) => String(m.mountPath)).filter((p: string) => !p.startsWith("/var/run/secrets"))
        const covered = file ? mounts.some((m) => file.startsWith(m)) : true
        add("warning", owner, "Running but not Ready", `container ${c.name}; readiness probe: ${text}`, file && !covered ? `the probe looks for ${file} and no volume is mounted there: unless the command itself creates it, nothing can, in any revision` : undefined)
      }
    }
  }

  // ---- controllers --------------------------------------------------------------------------------------------------------------------------------
  for (const d of by("Deployment")) {
    const want = d.spec?.replicas ?? 1
    const ready = d.status?.availableReplicas ?? 0
    if (want === 0) continue
    const stuck = (d.status?.conditions ?? []).find((c: Obj) => c.type === "Progressing" && c.status === "False")
    const owned = [...replicaSets.values()].filter((r) => (r.metadata?.ownerReferences ?? []).some((o: Obj) => o.name === name(d)))
    const revision = (r: Obj) => Number(r.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0)
    const newest = owned.toSorted((a, b) => revision(b) - revision(a))[0]
    const serving = owned.find((r) => (r.status?.readyReplicas ?? 0) > 0 && r !== newest)
    const image = (r?: Obj) => r?.spec?.template?.spec?.containers?.[0]?.image
    if (newest && serving && (newest.status?.readyReplicas ?? 0) === 0 && (newest.spec?.replicas ?? 0) > 0)
      add("warning", ref(d), "rollout stuck", `new revision ${revision(newest)} (${image(newest)}) has no ready pod; revision ${revision(serving)} (${image(serving)}) is still serving ${serving.status?.readyReplicas}/${want}`, "users are not down: the old ReplicaSet serves. A rollback to the serving revision is the candidate fix")
    else if (ready < want) add(stuck ? "critical" : "warning", ref(d), `${ready}/${want} available`, stuck ? `${stuck.reason}: ${stuck.message}` : "fewer pods available than wanted")
  }
  for (const s of [...by("StatefulSet"), ...by("DaemonSet")]) {
    const want = s.spec?.replicas ?? s.status?.desiredNumberScheduled ?? 0
    const ready = s.status?.readyReplicas ?? s.status?.numberReady ?? 0
    if (want > 0 && ready < want) add("warning", ref(s), `${ready}/${want} ready`, "fewer ready pods than wanted")
  }
  for (const v of by("PersistentVolumeClaim")) {
    if (v.status?.phase !== "Pending") continue
    const e = eventsFor(v)[0]
    add("critical", ref(v), "claim Pending", e ? `${e.reason}: ${e.message}` : `storageClassName ${v.spec?.storageClassName ?? "(default)"}`, "a claim stays Pending when its storage class does not exist or cannot provision: compare the class with `kubectl get storageclass`")
  }
  for (const c of by("CronJob")) {
    const failed = [...jobs.values()].filter((j) => (j.metadata?.ownerReferences ?? []).some((o: Obj) => o.name === name(c)) && (j.status?.failed ?? 0) > 0 && !(j.status?.succeeded ?? 0))
    if (failed.length) add("warning", ref(c), `${failed.length} failed job(s), none succeeded`, `schedule ${c.spec?.schedule}${c.spec?.suspend ? " (suspended)" : ""}; image ${c.spec?.jobTemplate?.spec?.template?.spec?.containers?.[0]?.image}`)
  }
  // a ReplicaSet that cannot create a single pod (a missing ServiceAccount, a quota, an admission refusal): there is no pod to look at, the reason lives in the ReplicaSet's own ReplicaFailure condition.
  // Only the newest ReplicaSet of a Deployment counts, an old one that failed long ago is history
  for (const d of by("Deployment")) {
    const owned = [...replicaSets.values()].filter((r) => (r.metadata?.ownerReferences ?? []).some((o: Obj) => o.name === name(d)))
    const newest = owned.sort((a, b) => Number(b.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0) - Number(a.metadata?.annotations?.["deployment.kubernetes.io/revision"] ?? 0))[0]
    const failure = (newest?.status?.conditions ?? []).find((c: Obj) => c.type === "ReplicaFailure" && c.status === "True")
    if (failure) add("critical", ref(d), "no pod can be created", `${failure.reason}: ${failure.message}`, "the ReplicaSet is refused before any pod exists, so there is no pod, no log and no pod event: the reason is this message (a missing ServiceAccount, a quota, an admission webhook)")
  }
  // a suspended CronJob creates no Job, so it fails nowhere and leaves no error to find: it just does not run. Often on purpose, so a warning that a person can declare intentional
  for (const c of by("CronJob"))
    if (c.spec?.suspend === true) add("warning", ref(c), "suspended: it never runs", `schedule ${c.spec?.schedule}; spec.suspend is true, so no Job is created and nothing fails`, "if this is on purpose, declare it in .naki/intent.yaml with a reason, an owner and an end date; if not, patch spec.suspend to false")
  // a Job of its own (not made by a CronJob) that ran out of retries: HolmesGPT's "job crashing" case
  for (const j of by("Job")) {
    if ((j.metadata?.ownerReferences ?? []).some((o: Obj) => o.kind === "CronJob")) continue
    const failed = (j.status?.conditions ?? []).find((c: Obj) => c.type === "Failed" && c.status === "True")
    if (failed || ((j.status?.failed ?? 0) > 0 && !(j.status?.succeeded ?? 0) && !(j.status?.active ?? 0)))
      add("critical", ref(j), "Job failed", failed ? `${failed.reason}: ${failed.message}` : `${j.status?.failed} failed pod(s), none succeeded`, "read the pod's last log lines for the error the container printed before it exited")
  }
  // K8sGPT's analyzers for the objects that quietly stop protecting or scaling something
  for (const h of by("HorizontalPodAutoscaler")) {
    const bad = (h.status?.conditions ?? []).find((c: Obj) => (c.type === "ScalingActive" || c.type === "AbleToScale") && c.status === "False")
    if (bad) add("warning", ref(h), "autoscaler cannot scale", `${bad.reason}: ${bad.message}`, "usually a missing metric (no metrics-server, or the target has no requests) or a target that does not exist")
  }
  for (const b of by("PodDisruptionBudget"))
    if ((b.status?.disruptionsAllowed ?? 1) === 0 && (b.status?.expectedPods ?? 0) > 0)
      add("info", ref(b), "allows no disruption", `healthy ${b.status?.currentHealthy ?? 0} of ${b.status?.expectedPods}; a node drain that needs one of them will hang`)
  for (const i of by("Ingress"))
    for (const rule of i.spec?.rules ?? [])
      for (const p of rule.http?.paths ?? []) {
        const svc = p.backend?.service?.name
        if (svc && !by("Service").some((x) => name(x) === svc)) add("critical", ref(i), "backend service does not exist", `path ${p.path ?? "/"} -> service ${svc}`)
      }
  for (const n of by("Node")) {
    const ready = (n.status?.conditions ?? []).find((c: Obj) => c.type === "Ready")
    if (ready && ready.status !== "True") add("critical", ref(n), "node not Ready", `${ready.reason}: ${ready.message}`)
    for (const c of n.status?.conditions ?? []) if (/Pressure$/.test(c.type) && c.status === "True") add("warning", ref(n), c.type, String(c.message ?? c.reason ?? ""))
  }
  // jobs that pile up: each run of a CronJob starts before the previous one ended (a failing job is another finding)
  for (const c of by("CronJob")) {
    const running = [...jobs.values()].filter((j) => (j.metadata?.ownerReferences ?? []).some((o: Obj) => o.name === name(c)) && (j.status?.active ?? 0) > 0 && !j.status?.completionTime)
    if (running.length >= 3)
      add("warning", ref(c), `${running.length} jobs are running at once`, `schedule ${c.spec?.schedule}; concurrencyPolicy ${c.spec?.concurrencyPolicy ?? "Allow"}; each run starts before the previous one ended`, "set concurrencyPolicy to Forbid (or Replace), or make the period longer than a run: the pile grows by one job per period and holds its resources")
  }
  const endpoints = new Map(by("Endpoints").map((o) => [name(o), o]))
  for (const s of by("Service")) {
    const selector = s.spec?.selector
    if (!selector || s.spec?.type === "ExternalName") continue
    const addresses = (endpoints.get(name(s))?.subsets ?? []).flatMap((x: Obj) => x.addresses ?? [])
    if (addresses.length) {
      // pods Ready and endpoints listed, and still nothing answers: the Service sends to a port no pod declares. containerPort is optional,
      // so this is only said when the matching pods DO declare ports and none of them is the target (a named target is looked up by name)
      const pods = by("Pod").filter((p) => Object.entries(selector).every(([k, v]) => p.metadata?.labels?.[k] === v))
      const declared = pods.flatMap((p) => (p.spec?.containers ?? []).flatMap((c: Obj) => c.ports ?? []))
      if (declared.length)
        for (const sp of s.spec?.ports ?? []) {
          const target = sp.targetPort ?? sp.port
          const ok = declared.some((d: Obj) => (typeof target === "number" ? d.containerPort === target : d.name === target))
          if (!ok)
            add("warning", ref(s), `targetPort ${target} is not a port any pod behind it declares`, `service port ${sp.port} -> targetPort ${target}; the pods declare ${[...new Set(declared.map((d: Obj) => d.containerPort))].join(", ")}; endpoints exist because the pods are Ready, not because anything listens there`, "containerPort is optional, so confirm with a request from inside the cluster before changing the Service")
        }
      continue
    }
    const matching = by("Pod").filter((p) => Object.entries(selector).every(([k, v]) => p.metadata?.labels?.[k] === v)).length
    add("warning", ref(s), "no ready endpoints", matching ? `selector matches ${matching} pod(s), none Ready` : "selector matches no pod", matching ? undefined : "the selector and the pod labels do not agree")
  }
  for (const q of by("ResourceQuota"))
    for (const [k, hard] of Object.entries<string>(q.status?.hard ?? {})) {
      const used = q.status?.used?.[k]
      if (used !== undefined && cpuCores(used) + memBytes(used) > 0 && hard === used) add("warning", ref(q), `quota exhausted: ${k}`, `${used} of ${hard} used`, "new pods are refused (FailedCreate: exceeded quota)")
    }

  // ---- the Warning events that no finding already explains -----------------------------------------------------------------------------------------
  const seenReasons = new Set(raw.map((f) => `${f.owner}`))
  const grouped = new Map<string, { reason: string; object: string; message: string; count: number }>()
  // an event outlives its object (an hour by default): one about a pod that no longer exists is history, and reads as a current fault
  const exists = new Set(items.filter((o) => kindOf(o) !== "Event").map((o) => ref(o)))
  for (const e of warnings) {
    if (!exists.has(`${e.involvedObject?.kind}/${e.involvedObject?.name}`)) continue
    if (["BackOff", "Failed", "FailedMount", "Unhealthy"].includes(e.reason) === false && ageMs(e.lastTimestamp ?? e.eventTime, now) > 3 * 3600_000) continue
    const object = `${e.involvedObject?.kind}/${e.involvedObject?.name}`
    const key = `${e.reason}|${object.replace(/-[a-z0-9]{5,10}(-[a-z0-9]{5})?$/, "")}`
    const g = grouped.get(key) ?? { reason: e.reason, object, message: String(e.message ?? ""), count: 0 }
    g.count += e.count ?? 1
    grouped.set(key, g)
  }
  for (const g of [...grouped.values()].toSorted((a, b) => b.count - a.count).slice(0, 6)) {
    const known = [...seenReasons].some((o) => g.object.includes(o.split("/")[1] ?? "§"))
    if (!known) add("info", g.object, `event ${g.reason} (x${g.count})`, g.message)
  }

  // ---- merge what repeats (three pods with the same fault are one finding), order by severity -------------------------------------------------------
  const merged = new Map<string, Finding>()
  for (const f of raw) {
    const key = `${f.severity}|${f.owner}|${f.what}`
    const had = merged.get(key)
    if (had) had.count++
    else merged.set(key, { ...f })
    if (f.severity !== "info") problemOwners.add(f.owner)
  }
  // the same harmless thing on a dozen pods (a sleep ended after a pause of the host) is one line, not a dozen: a long answer is paid for in tokens and in the reader's attention
  const CLEAN = "restarted after a clean exit"
  const clean = [...merged.values()].filter((f) => f.what === CLEAN)
  for (const f of clean) merged.delete(`${f.severity}|${f.owner}|${f.what}`)
  // what a person has declared intentional (a file only a person writes) is not raised again; an expired declaration is raised, with the note that it expired
  const declared: Triage["declared"] = []
  for (const [key, f] of [...merged]) {
    const d = f.severity === "info" ? undefined : declaredFor(f.owner, f.what, intents, now)
    if (!d) continue
    if (d.expired) {
      f.hint = `${f.hint ? `${f.hint} ` : ""}[a declaration that this is intentional ended ${d.intent.until} (${d.intent.owner}: ${d.intent.reason}); it applies no more]`
      continue
    }
    declared.push({ finding: f, declared: d })
    merged.delete(key)
  }
  const findings = [...merged.values()].toSorted((a, b) => rank[a.severity] - rank[b.severity] || a.owner.localeCompare(b.owner))
  if (clean.length) {
    const names = clean.map((f) => `${f.owner}${f.count > 1 ? ` x${f.count}` : ""}`)
    findings.push({ severity: "info", owner: `${clean.length} workload(s)`, what: `${CLEAN} (a sleep or a short job ended, not a crash)`, evidence: `${names.slice(0, 10).join(", ")}${names.length > 10 ? `, and ${names.length - 10} more` : ""}`, count: clean.reduce((n, f) => n + f.count, 0) })
  }

  // ---- what is healthy by status, and what each workload reserves ---------------------------------------------------------------------------------
  const healthy = [...by("Deployment"), ...by("StatefulSet")]
    .filter((o) => !problemOwners.has(ref(o)) && (o.spec?.replicas ?? 1) > 0)
    .map((o) => `${ref(o)} ${o.status?.readyReplicas ?? o.status?.availableReplicas ?? 0}/${o.spec?.replicas ?? 1}`)
  const requests = [...by("Deployment"), ...by("StatefulSet")].map((o) => {
    const containers: Obj[] = o.spec?.template?.spec?.containers ?? []
    return {
      owner: ref(o),
      replicas: o.spec?.replicas ?? 1,
      cpu: containers.reduce((sum, c) => sum + cpuCores(c.resources?.requests?.cpu), 0) * (o.spec?.replicas ?? 1),
      memory: containers.reduce((sum, c) => sum + memBytes(c.resources?.requests?.memory), 0) * (o.spec?.replicas ?? 1),
    }
  })
  // what a workload reserves is not a "finding" (it is healthy), but it is exactly what a cost question calls waste: a person's declaration that the reservation is on purpose has to reach THAT line too
  for (const r of requests) r.intent = declaredFor(r.owner, "reserved capacity requests waste", intents, now)
  const counts = Object.fromEntries(["Pod", "Deployment", "StatefulSet", "CronJob", "Service", "PersistentVolumeClaim", "Job", "Node"].map((k) => [k, by(k).length]))
  return { findings, declared, changes: [], healthy, requests, counts }
}

const mi = (bytes: number) => `${Math.round(bytes / 1024 ** 2)}Mi`

export function render(t: Triage, scope: string): string {
  const groups = (severity: Severity) => t.findings.filter((f) => f.severity === severity)
  const line = (f: Finding) => `- ${f.owner}${f.count > 1 ? ` (x${f.count})` : ""}: ${f.what}\n    evidence: ${f.evidence}${f.hint ? `\n    note: ${f.hint}` : ""}`
  const out = [`Triage of ${scope}: ${t.findings.filter((f) => f.severity !== "info").length} problem(s) in ${new Set(t.findings.filter((f) => f.severity !== "info").map((f) => f.owner)).size} workload(s); ${t.counts.Pod ?? 0} pods, ${t.counts.Deployment ?? 0} deployments, ${t.counts.StatefulSet ?? 0} statefulsets, ${t.counts.CronJob ?? 0} cronjobs.`]
  for (const [title, severity] of [["CRITICAL", "critical"], ["WARNING", "warning"], ["NOT PROBLEMS (information)", "info"]] as const) {
    const rows = groups(severity)
    if (rows.length) out.push(`\n${title}\n${rows.map(line).join("\n")}`)
  }
  if (t.declared.length)
    out.push(`\nDECLARED INTENTIONAL by a person (.naki/intent.yaml; not problems to raise, but say they exist and when the declaration ends):\n${t.declared.map(({ finding, declared }) => `- ${finding.owner}: ${finding.what}${finding.count > 1 ? ` (x${finding.count})` : ""} -- ${declared.intent.reason} (owner ${declared.intent.owner}, until ${declared.intent.until})`).join("\n")}`)
  if (t.changes.length) out.push(`\n${renderChanges(t.changes)}`)
  if (t.healthy.length) out.push(`\nHEALTHY by status (a workload's name says nothing): ${t.healthy.join(", ")}`)
  const reserve = t.requests.filter((r) => r.cpu > 0 || r.memory > 0).toSorted((a, b) => b.cpu - a.cpu).slice(0, 8)
  if (reserve.length) out.push(`\nRESERVED (requests x replicas, from the spec; NOT usage): ${reserve.map((r) => `${r.owner} ${Math.round(r.cpu * 1000)}m/${mi(r.memory)}${r.intent ? (r.intent.expired ? ` [a declaration that this is intentional ended ${r.intent.intent.until} (${r.intent.intent.owner}: ${r.intent.intent.reason}); it applies no more]` : ` [DECLARED INTENTIONAL by a person: ${r.intent.intent.reason}; owner ${r.intent.intent.owner}; until ${r.intent.intent.until}]`) : ""}`).join(", ")}`)
  out.push("\nNOT LOOKED AT: container logs, live usage (kubectl top, metrics), nodes and the control plane, other namespaces, network paths. A finding above is what the objects report; whether it is the cause is yours to establish.")
  return out.join("\n")
}
