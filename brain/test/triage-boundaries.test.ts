import { expect, test } from "bun:test"
import { analyze, cpuCores, memBytes, render } from "../tool/_shared/triage"

// Boundaries of the namespace sweep, one assertion per threshold. Added after a mutation run (brain/script/mutate.ts) showed that 92 of 150 changes to triage.ts went unnoticed: the thresholds
// (how many restarts make a crash, how old a ContainerCreating must be, what an empty selector means) were encoded in the code and in no test.
const now = Date.parse("2026-12-04T15:00:00Z")
const mins = (n: number) => new Date(now - n * 60_000).toISOString()
const meta = (name: string, extra: Record<string, unknown> = {}) => ({ name, creationTimestamp: mins(600), ...extra })
const pod = (name: string, containerStatus: Record<string, unknown>, extra: Record<string, unknown> = {}, spec: Record<string, unknown> = {}) => ({
  kind: "Pod",
  metadata: meta(name, extra),
  spec: { containers: [{ name: "c" }], ...spec },
  status: { phase: "Running", containerStatuses: [{ name: "c", ready: true, restartCount: 0, state: { running: {} }, ...containerStatus }] },
})
const whatOf = (items: unknown[], owner: string) => analyze({ items: items as never[] }, now).findings.filter((f) => f.owner === owner).map((f) => `${f.severity}:${f.what}`)

test("units: millicores, whole cores, bytes in both bases, and shapes that mean nothing", () => {
  expect(cpuCores("")).toBe(0)
  expect(cpuCores("250m")).toBe(0.25)
  expect(cpuCores("1500m")).toBe(1.5)
  expect(memBytes("1K")).toBe(1000)
  expect(memBytes("1Ki")).toBe(1024)
  expect(memBytes("2M")).toBe(2_000_000)
  expect(memBytes("1Ti")).toBe(1024 ** 4)
  expect(memBytes("1.5Gi")).toBe(1.5 * 1024 ** 3)
  expect(memBytes("")).toBe(0)
  expect(memBytes("5XB")).toBe(0)
})

test("restarts: one failed restart is not yet a finding, two are; a clean exit needs a restart and a running container", () => {
  const exit1 = (restartCount: number) => pod("p", { restartCount, state: { waiting: { reason: "Completed" } }, lastState: { terminated: { reason: "Error", exitCode: 1 } } })
  expect(whatOf([exit1(1)], "Pod/p")).toEqual([])
  expect(whatOf([exit1(2)], "Pod/p")).toEqual(["warning:restarting (Error)"])
  const clean = (restartCount: number, running: boolean) => pod("p", { restartCount, state: running ? { running: {} } : { terminated: { reason: "Completed" } }, lastState: { terminated: { reason: "Completed", exitCode: 0 } } })
  // clean restarts are folded into one line of information, whichever pods they are on
  const cleanLines = (items: unknown[]) => analyze({ items: items as never[] }, now).findings.filter((f) => f.what.startsWith("restarted after a clean exit")).map((f) => `${f.severity}:${f.evidence}`)
  expect(cleanLines([clean(1, true)])).toEqual(["info:Pod/p"])
  expect(cleanLines([clean(0, true)])).toEqual([]) // never restarted
  expect(cleanLines([clean(1, false)])).toEqual([]) // not running now: not this finding
})

test("ContainerCreating is a finding only after two minutes, and names the failed mount when an event says so", () => {
  const creating = (ageMinutes: number) => pod("p", { ready: false, state: { waiting: { reason: "ContainerCreating" } } }, { creationTimestamp: mins(ageMinutes) })
  expect(whatOf([creating(2)], "Pod/p")).toEqual([]) // exactly two minutes is still starting
  expect(whatOf([creating(3)], "Pod/p")).toEqual(["critical:stuck creating"])
  const event = { kind: "Event", type: "Warning", reason: "FailedMount", message: 'configmap "inventory-config" not found', lastTimestamp: mins(1), involvedObject: { kind: "Pod", name: "p" } }
  const f = analyze({ items: [creating(5), event] as never[] }, now).findings.find((x) => x.owner === "Pod/p")!
  expect(f.evidence).toContain("inventory-config")
  expect(f.hint).toContain("mounts is missing")
})

test("a Pending pod that the scheduler refuses says why; a Pending one that is merely young is not a finding", () => {
  const refused = { kind: "Pod", metadata: meta("p"), spec: { containers: [{ name: "c" }] }, status: { phase: "Pending", conditions: [{ type: "PodScheduled", status: "False", reason: "Unschedulable", message: "0/2 nodes match the node selector" }] } }
  expect(whatOf([refused], "Pod/p")).toEqual(["critical:cannot be scheduled"])
  const fine = { kind: "Pod", metadata: meta("q"), spec: { containers: [{ name: "c" }] }, status: { phase: "Pending", conditions: [{ type: "PodScheduled", status: "True" }] } }
  expect(whatOf([fine], "Pod/q")).toEqual([])
  const evicted = { kind: "Pod", metadata: meta("e"), spec: { containers: [] }, status: { phase: "Failed", reason: "Evicted", message: "The node was low on resource: memory" } }
  expect(analyze({ items: [evicted] as never[] }, now).findings[0]).toMatchObject({ what: "evicted", severity: "warning" })
})

test("workloads: StatefulSets and DaemonSets with fewer ready than wanted, a Deployment scaled to zero is not unavailable, a missing field means one replica", () => {
  const sts = (ready: number, want: number) => ({ kind: "StatefulSet", metadata: meta("db"), spec: { replicas: want }, status: { readyReplicas: ready } })
  expect(whatOf([sts(1, 2)], "StatefulSet/db")).toEqual(["warning:1/2 ready"])
  expect(whatOf([sts(2, 2)], "StatefulSet/db")).toEqual([])
  expect(whatOf([sts(0, 0)], "StatefulSet/db")).toEqual([]) // wants none
  const ds = { kind: "DaemonSet", metadata: meta("agent"), spec: {}, status: { desiredNumberScheduled: 3, numberReady: 2 } }
  expect(whatOf([ds], "DaemonSet/agent")).toEqual(["warning:2/3 ready"])
  const dep = (spec: Record<string, unknown>, status: Record<string, unknown>) => ({ kind: "Deployment", metadata: meta("d"), spec, status })
  expect(whatOf([dep({ replicas: 0 }, {})], "Deployment/d")).toEqual([])
  expect(whatOf([dep({}, { availableReplicas: 0 })], "Deployment/d")).toEqual(["warning:0/1 available"]) // no replicas field: one
  expect(whatOf([dep({ replicas: 2 }, { availableReplicas: 2 })], "Deployment/d")).toEqual([])
  expect(whatOf([dep({ replicas: 2 }, { availableReplicas: 1, conditions: [{ type: "Progressing", status: "False", reason: "ProgressDeadlineExceeded", message: "timed out" }] })], "Deployment/d")).toEqual(["critical:1/2 available"])
  expect(whatOf([dep({ replicas: 2 }, { availableReplicas: 1, conditions: [{ type: "Progressing", status: "True" }] })], "Deployment/d")).toEqual(["warning:1/2 available"])
})

test("services: no endpoints is a finding, and it says whether the selector matches pods that are not Ready or no pod at all", () => {
  const svc = { kind: "Service", metadata: meta("orders"), spec: { selector: { app: "orders" } } }
  const matching = pod("o1", { ready: false }, { labels: { app: "orders" } })
  const ofService = (items: unknown[]) => analyze({ items: items as never[] }, now).findings.find((f) => f.owner === "Service/orders")
  const none = ofService([svc])!
  expect(none.evidence).toBe("selector matches no pod")
  expect(none.hint).toContain("do not agree")
  const some = ofService([svc, matching])!
  expect(some.evidence).toBe("selector matches 1 pod(s), none Ready")
  expect(some.hint).toBeUndefined()
  const ready = { kind: "Endpoints", metadata: meta("orders"), subsets: [{ addresses: [{ ip: "10.0.0.1" }] }] }
  expect(analyze({ items: [svc, ready] as never[] }, now).findings).toEqual([])
  expect(analyze({ items: [{ kind: "Service", metadata: meta("x"), spec: { type: "ExternalName" } }] as never[] }, now).findings).toEqual([]) // no selector
  const partial = pod("o2", {}, { labels: { app: "orders", tier: "web" } })
  const two = { kind: "Service", metadata: meta("orders"), spec: { selector: { app: "orders", tier: "db" } } }
  expect(ofService([two, partial])?.evidence).toBe("selector matches no pod") // every label must match
})

test("quota: only a quota that is used up is a finding; Jobs: failed and none succeeded or still active", () => {
  const quota = (used: string, hard: string) => ({ kind: "ResourceQuota", metadata: meta("q"), status: { hard: { pods: hard }, used: { pods: used } } })
  expect(whatOf([quota("10", "10")], "ResourceQuota/q")).toEqual(["warning:quota exhausted: pods"])
  expect(whatOf([quota("9", "10")], "ResourceQuota/q")).toEqual([])
  expect(whatOf([quota("0", "0")], "ResourceQuota/q")).toEqual([]) // nothing is used, nothing is exhausted
  const job = (status: Record<string, unknown>) => ({ kind: "Job", metadata: meta("j"), status })
  expect(whatOf([job({ failed: 1 })], "Job/j")).toEqual(["critical:Job failed"])
  expect(whatOf([job({ failed: 1, succeeded: 1 })], "Job/j")).toEqual([])
  expect(whatOf([job({ failed: 1, active: 1 })], "Job/j")).toEqual([])
  expect(whatOf([job({ failed: 0 })], "Job/j")).toEqual([])
  expect(whatOf([job({ failed: 0, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded", message: "m" }] })], "Job/j")).toEqual(["critical:Job failed"])
  expect(whatOf([job({ conditions: [{ type: "Failed", status: "False" }] })], "Job/j")).toEqual([])
})

test("autoscalers and budgets: a condition that is False is a finding, a PDB that allows nothing is information only when pods are expected", () => {
  const hpa = (type: string, status: string) => ({ kind: "HorizontalPodAutoscaler", metadata: meta("h"), status: { conditions: [{ type, status, reason: "R", message: "m" }] } })
  expect(whatOf([hpa("ScalingActive", "False")], "HorizontalPodAutoscaler/h")).toEqual(["warning:autoscaler cannot scale"])
  expect(whatOf([hpa("AbleToScale", "False")], "HorizontalPodAutoscaler/h")).toEqual(["warning:autoscaler cannot scale"])
  expect(whatOf([hpa("ScalingActive", "True")], "HorizontalPodAutoscaler/h")).toEqual([])
  expect(whatOf([hpa("ScalingLimited", "False")], "HorizontalPodAutoscaler/h")).toEqual([])
  const pdb = (allowed: number | undefined, expected: number) => ({ kind: "PodDisruptionBudget", metadata: meta("b"), status: { disruptionsAllowed: allowed, expectedPods: expected, currentHealthy: expected } })
  expect(whatOf([pdb(0, 2)], "PodDisruptionBudget/b")).toEqual(["info:allows no disruption"])
  expect(whatOf([pdb(1, 2)], "PodDisruptionBudget/b")).toEqual([])
  expect(whatOf([pdb(0, 0)], "PodDisruptionBudget/b")).toEqual([])
  expect(whatOf([pdb(undefined, 2)], "PodDisruptionBudget/b")).toEqual([]) // unknown is not "none"
})

test("events: a Warning older than three hours is dropped unless it is a standing kind; at most six are kept, most frequent first; the count adds up", () => {
  const live = pod("p", {})
  const ev = (reason: string, name: string, ageMinutes: number, count = 1) => ({ kind: "Event", type: "Warning", reason, message: "m", count, lastTimestamp: mins(ageMinutes), involvedObject: { kind: "Pod", name } })
  const withLive = (names: string[]) => names.map((n) => pod(n, {}))
  const old = analyze({ items: [...withLive(["a", "b"]), ev("Odd", "a", 200), ev("Unhealthy", "b", 200)] as never[] }, now).findings
  expect(old.map((f) => f.what)).toEqual(["event Unhealthy (x1)"]) // the standing kind stays, the old oddity goes
  const many = ["a", "b", "c", "d", "e", "f", "g", "h"]
  const kept = analyze({ items: [...withLive(many), ...many.map((n, i) => ev(`R${i}`, n, 5, i + 1))] as never[] }, now).findings
  expect(kept).toHaveLength(6)
  // the six most frequent are kept (R2..R7), the two rarest dropped; the output is ordered by owner, not by count
  expect(kept.map((f) => f.what).sort()).toEqual(["event R2 (x3)", "event R3 (x4)", "event R4 (x5)", "event R5 (x6)", "event R6 (x7)", "event R7 (x8)"])
  void live
})

test("repeated events on pods of one workload are one finding whose count is summed", () => {
  const pods = ["web-5d8f7c9b4d-abcde", "web-5d8f7c9b4d-fghij"].map((n) => pod(n, {}))
  const ev = (name: string, count: number) => ({ kind: "Event", type: "Warning", reason: "BackOff", message: "m", count, lastTimestamp: mins(1), involvedObject: { kind: "Pod", name } })
  const f = analyze({ items: [...pods, ev("web-5d8f7c9b4d-abcde", 3), ev("web-5d8f7c9b4d-fghij", 4)] as never[] }, now).findings
  expect(f).toHaveLength(1)
  expect(f[0]!.what).toBe("event BackOff (x7)")
})

test("rendering: the headline counts problems and workloads, a repeated finding shows (xN), the reservation list is sorted and capped at eight", () => {
  const deps = Array.from({ length: 10 }, (_, i) => ({ kind: "Deployment", metadata: meta(`d${i}`), spec: { replicas: 1, template: { spec: { containers: [{ name: "c", resources: { requests: { cpu: `${(i + 1) * 100}m`, memory: "64Mi" } } }] } } }, status: { availableReplicas: 1 } }))
  const text = render(analyze({ items: deps as never[] }, now), "namespace n")
  const reserved = /RESERVED[^:]*: (.*)/.exec(text)![1]!.split(", ")
  expect(reserved).toHaveLength(8)
  expect(reserved[0]).toBe("Deployment/d9 1000m/64Mi") // biggest first
  expect(text).toContain("0 problem(s) in 0 workload(s)")
  const three = ["a", "b", "c"].map((n) => pod(`x-${n}`, { ready: false, state: { waiting: { reason: "ImagePullBackOff", message: "no such host" } } }, { ownerReferences: [{ kind: "Job", name: "j", controller: true }] }))
  const t = render(analyze({ items: [...three, { kind: "Job", metadata: meta("j"), ownerReferences: [] }] as never[] }, now), "namespace n")
  expect(t).toContain("(x3)")
  expect(t).toContain("1 problem(s) in 1 workload(s)")
})
