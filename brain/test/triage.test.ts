import { expect, test } from "bun:test"
import { analyze, cpuCores, memBytes, render } from "../tool/_shared/triage"

const now = Date.parse("2026-12-04T15:00:00Z")
const minutesAgo = (n: number) => new Date(now - n * 60_000).toISOString()
const meta = (name: string, extra: Record<string, unknown> = {}) => ({ name, namespace: "demo", creationTimestamp: minutesAgo(600), ...extra })
const owner = (kind: string, name: string) => [{ kind, name, controller: true }]

const pod = (name: string, status: Record<string, unknown>, spec: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ kind: "Pod", metadata: meta(name, extra), spec: { containers: [{ name: "c" }], ...spec }, status: { phase: "Running", ...status } })
const running = (restarts = 0, last?: Record<string, unknown>, ready = true) => ({ containerStatuses: [{ name: "c", ready, restartCount: restarts, state: { running: {} }, ...(last ? { lastState: { terminated: last } } : {}) }] })

const fixture = {
  items: [
    // llm-serving: Running, never Ready, probe reads a file under a path nothing is mounted at; two ReplicaSets
    { kind: "Deployment", metadata: meta("llm-serving"), spec: { replicas: 1, template: { spec: { containers: [{ name: "server", resources: { requests: { cpu: "100m", memory: "128Mi" } } }] } } }, status: { availableReplicas: 0, conditions: [{ type: "Progressing", status: "True" }] } },
    { kind: "ReplicaSet", metadata: meta("llm-serving-aaa", { ownerReferences: owner("Deployment", "llm-serving"), annotations: { "deployment.kubernetes.io/revision": "1" } }), spec: { replicas: 0, template: { spec: { containers: [{ image: "busybox" }] } } }, status: { readyReplicas: 0 } },
    pod("llm-serving-aaa-x1", { ...running(0, undefined, false) }, { containers: [{ name: "c", readinessProbe: { exec: { command: ["sh", "-c", "test -f /models/qwen/ready"] } } }] }, { ownerReferences: owner("ReplicaSet", "llm-serving-aaa") }),
    // release-web: a rollout stuck on a bad tag while the old revision serves
    { kind: "Deployment", metadata: meta("release-web"), spec: { replicas: 2, template: { spec: { containers: [{ name: "app" }] } } }, status: { availableReplicas: 2, conditions: [{ type: "Progressing", status: "True" }] } },
    { kind: "ReplicaSet", metadata: meta("release-web-old", { ownerReferences: owner("Deployment", "release-web"), annotations: { "deployment.kubernetes.io/revision": "1" } }), spec: { replicas: 2, template: { spec: { containers: [{ image: "busybox:1.36" }] } } }, status: { readyReplicas: 2 } },
    { kind: "ReplicaSet", metadata: meta("release-web-new", { ownerReferences: owner("Deployment", "release-web"), annotations: { "deployment.kubernetes.io/revision": "2" } }), spec: { replicas: 1, template: { spec: { containers: [{ image: "busybox:9.99-no-such-tag" }] } } }, status: { readyReplicas: 0 } },
    pod("release-web-new-p", { phase: "Pending", containerStatuses: [{ name: "c", ready: false, restartCount: 0, state: { waiting: { reason: "ImagePullBackOff", message: 'Back-off pulling image "busybox:9.99-no-such-tag"' } } }] }, {}, { ownerReferences: owner("ReplicaSet", "release-web-new") }),
    // payments-api: a bare pod that exits 1 every time
    pod("payments-api", { containerStatuses: [{ name: "c", ready: false, restartCount: 9, state: { waiting: { reason: "CrashLoopBackOff", message: "back-off 5m0s restarting failed container" } }, lastState: { terminated: { reason: "Error", exitCode: 1 } } }] }),
    // a missing Secret, and an OOM kill at a tiny limit
    pod("billing-worker", { phase: "Pending", containerStatuses: [{ name: "c", ready: false, restartCount: 0, state: { waiting: { reason: "CreateContainerConfigError", message: 'secret "billing-secret" not found' } } }] }),
    pod("search-indexer-p", { containerStatuses: [{ name: "c", ready: false, restartCount: 12, state: { waiting: { reason: "CrashLoopBackOff" } }, lastState: { terminated: { reason: "OOMKilled", exitCode: 137 } } }] }, { containers: [{ name: "c", resources: { limits: { memory: "16Mi" } } }] }),
    // names lie: both of these are healthy; one only restarted after sleep 36000 ended cleanly
    pod("crash-loop", { ...running() }),
    pod("oom-killed", { ...running(1, { reason: "Completed", exitCode: 0 }) }),
    pod("job-done-x", { phase: "Succeeded" }),
    // a stuck volume claim and a nightly job that cannot pull
    { kind: "PersistentVolumeClaim", metadata: meta("uploads"), spec: { storageClassName: "fast-ssd" }, status: { phase: "Pending" } },
    { kind: "Event", type: "Warning", reason: "ProvisioningFailed", message: 'storageclass.storage.k8s.io "fast-ssd" not found', lastTimestamp: minutesAgo(5), involvedObject: { kind: "PersistentVolumeClaim", name: "uploads" } },
    { kind: "CronJob", metadata: meta("nightly-sync"), spec: { schedule: "*/5 * * * *", jobTemplate: { spec: { template: { spec: { containers: [{ image: "registry.invalid/x:1" }] } } } } } },
    { kind: "Job", metadata: meta("nightly-sync-1", { ownerReferences: owner("CronJob", "nightly-sync") }), status: { failed: 1 } },
    { kind: "Job", metadata: meta("nightly-sync-2", { ownerReferences: owner("CronJob", "nightly-sync") }), status: { failed: 1 } },
    pod("nightly-sync-1-p", { phase: "Pending", containerStatuses: [{ name: "c", ready: false, restartCount: 0, state: { waiting: { reason: "ImagePullBackOff", message: "no such host" } } }] }, {}, { ownerReferences: owner("Job", "nightly-sync-1") }),
    pod("nightly-sync-2-p", { phase: "Pending", containerStatuses: [{ name: "c", ready: false, restartCount: 0, state: { waiting: { reason: "ImagePullBackOff", message: "no such host" } } }] }, {}, { ownerReferences: owner("Job", "nightly-sync-2") }),
    // a healthy workload that reserves a lot, and a service with no endpoints
    { kind: "Deployment", metadata: meta("report-batch"), spec: { replicas: 3, template: { spec: { containers: [{ name: "app", resources: { requests: { cpu: "400m", memory: "512Mi" } } }] } } }, status: { availableReplicas: 3, readyReplicas: 3 } },
    { kind: "Service", metadata: meta("orders"), spec: { selector: { app: "orders" } } },
  ],
}

test("units are read as numbers and an unknown shape is zero, not a guess", () => {
  expect(cpuCores("400m")).toBeCloseTo(0.4)
  expect(cpuCores("2")).toBe(2)
  expect(cpuCores("weird")).toBe(0)
  expect(memBytes("512Mi")).toBe(512 * 1024 * 1024)
  expect(memBytes("1Gi")).toBe(1024 ** 3)
  expect(memBytes("???")).toBe(0)
})

test("every fault of the stands is found, under the workload that owns it, from status and not from names", () => {
  const t = analyze(fixture, now)
  const find = (owner: string, what: RegExp) => t.findings.find((f) => f.owner === owner && what.test(f.what))
  expect(find("Deployment/llm-serving", /not Ready/)?.hint).toContain("/models/qwen/ready") // the probe file with no volume mounted there
  expect(find("Deployment/release-web", /rollout stuck/)?.evidence).toMatch(/revision 2 \(busybox:9\.99-no-such-tag\).*revision 1 \(busybox:1\.36\).*2\/2/)
  expect(find("Pod/payments-api", /CrashLoopBackOff/)?.severity).toBe("critical")
  expect(find("Pod/billing-worker", /CreateContainerConfigError/)?.hint).toContain("does not exist")
  expect(find("Pod/search-indexer-p", /OOMKilled/)?.evidence).toContain("limit 16Mi")
  expect(find("Pod/search-indexer-p", /OOMKilled/)?.hint).toContain("cutting it makes it worse")
  expect(find("PersistentVolumeClaim/uploads", /Pending/)?.evidence).toContain("fast-ssd")
  expect(find("Service/orders", /no ready endpoints/)).toBeDefined()
})

test("two failing jobs of one CronJob are one finding about the CronJob", () => {
  const t = analyze(fixture, now)
  const jobs = t.findings.filter((f) => f.owner === "CronJob/nightly-sync")
  expect(jobs.map((f) => f.what).sort()).toEqual(["2 failed job(s), none succeeded", "ImagePullBackOff"])
  expect(jobs.find((f) => f.what === "ImagePullBackOff")?.count).toBe(2)
})

test("names that sound like faults are not findings, and restarts after a clean exit are one line of information", () => {
  const t = analyze(fixture, now)
  expect(t.findings.some((f) => f.owner === "Pod/crash-loop")).toBe(false)
  const restart = t.findings.find((f) => f.what.startsWith("restarted after a clean exit"))
  expect(restart?.severity).toBe("info")
  expect(restart?.evidence).toContain("Pod/oom-killed")
  expect(t.findings.filter((f) => f.what.startsWith("restarted after a clean exit"))).toHaveLength(1)
  expect(t.findings.some((f) => f.owner.includes("job-done"))).toBe(false)
})

test("an event about an object that no longer exists is history, not a finding", () => {
  const t = analyze(
    {
      items: [
        pod("alive", { ...running(0, undefined, true) }),
        { kind: "Event", type: "Warning", reason: "Failed", message: "old pull error", lastTimestamp: minutesAgo(5), involvedObject: { kind: "Pod", name: "long-gone" } },
        { kind: "Event", type: "Warning", reason: "Unhealthy", message: "probe failed", lastTimestamp: minutesAgo(5), involvedObject: { kind: "Pod", name: "alive" } },
      ],
    },
    now,
  )
  expect(t.findings.map((f) => f.owner)).toEqual(["Pod/alive"])
})

test("severity orders the output, healthy workloads and reservations are listed, and what was not looked at is said", () => {
  const t = analyze(fixture, now)
  const order = t.findings.map((f) => f.severity)
  expect(order).toEqual([...order].sort((a, b) => ({ critical: 0, warning: 1, info: 2 })[a] - ({ critical: 0, warning: 1, info: 2 })[b]))
  expect(t.healthy).toContain("Deployment/report-batch 3/3")
  expect(t.healthy.some((h) => h.startsWith("Deployment/llm-serving"))).toBe(false)
  const text = render(t, "namespace demo")
  expect(text).toContain("RESERVED")
  expect(text).toContain("Deployment/report-batch 1200m/1536Mi")
  expect(text).toContain("NOT LOOKED AT")
  expect(text).toContain("NOT PROBLEMS")
})

test("an empty namespace is an empty answer, not an error", () => {
  const t = analyze({ items: [] }, now)
  expect(t.findings).toEqual([])
  expect(render(t, "namespace empty")).toContain("0 problem(s)")
})

test("a Job of its own that ran out of retries, a stuck autoscaler, a backend that does not exist and a node that is not Ready are found", () => {
  const t = analyze(
    {
      items: [
        { kind: "Job", metadata: meta("report-export"), status: { failed: 2, conditions: [{ type: "Failed", status: "True", reason: "BackoffLimitExceeded", message: "Job has reached the specified backoff limit" }] } },
        { kind: "Job", metadata: meta("made-by-cron", { ownerReferences: owner("CronJob", "c") }), status: { failed: 1 } },
        { kind: "HorizontalPodAutoscaler", metadata: meta("web"), status: { conditions: [{ type: "ScalingActive", status: "False", reason: "FailedGetResourceMetric", message: "no metrics" }] } },
        { kind: "Ingress", metadata: meta("shop"), spec: { rules: [{ http: { paths: [{ path: "/", backend: { service: { name: "shop-svc" } } }] } }] } },
        { kind: "Node", metadata: meta("n1"), status: { conditions: [{ type: "Ready", status: "False", reason: "KubeletNotReady", message: "runtime down" }, { type: "MemoryPressure", status: "True", message: "low" }] } },
        { kind: "PodDisruptionBudget", metadata: meta("db"), status: { disruptionsAllowed: 0, expectedPods: 2, currentHealthy: 2 } },
      ],
    },
    now,
  )
  const find = (owner: string) => t.findings.find((f) => f.owner === owner)
  expect(find("Job/report-export")?.what).toBe("Job failed")
  expect(find("Job/made-by-cron")).toBeUndefined() // its CronJob owns the finding
  expect(find("HorizontalPodAutoscaler/web")?.evidence).toContain("FailedGetResourceMetric")
  expect(find("Ingress/shop")?.evidence).toContain("shop-svc")
  expect(find("Node/n1")?.what).toBe("node not Ready")
  expect(t.findings.some((f) => f.owner === "Node/n1" && f.what === "MemoryPressure")).toBe(true)
  expect(find("PodDisruptionBudget/db")?.severity).toBe("info")
})

test("a CronJob whose runs overlap is one finding that names the policy", () => {
  const job = (n: string) => ({ kind: "Job", metadata: meta(n, { ownerReferences: owner("CronJob", "report-builder") }), status: { active: 1 } })
  const t = analyze({ items: [{ kind: "CronJob", metadata: meta("report-builder"), spec: { schedule: "*/1 * * * *", concurrencyPolicy: "Allow" } }, job("a"), job("b"), job("c")] }, now)
  const f = t.findings.find((x) => x.owner === "CronJob/report-builder")
  expect(f?.what).toBe("3 jobs are running at once")
  expect(f?.evidence).toContain("concurrencyPolicy Allow")
  expect(f?.hint).toContain("Forbid")
  const two = analyze({ items: [{ kind: "CronJob", metadata: meta("c"), spec: {} }, job("a"), job("b")] }, now)
  expect(two.findings).toEqual([])
})

// found by stand E: the pods are Ready and the endpoints are listed, yet the Service sends to a port nothing declares
const web = (ports: unknown[] | undefined, svcPorts: unknown[]) => ({
  items: [
    { kind: "Service", metadata: meta("web"), spec: { selector: { app: "web" }, ports: svcPorts } },
    { kind: "Endpoints", metadata: meta("web"), subsets: [{ addresses: [{ ip: "10.0.0.1" }] }] },
    pod("web-1", { ...running() }, { containers: [{ name: "c", ...(ports ? { ports } : {}) }] }, { labels: { app: "web" } }),
  ],
})
test("a Service whose targetPort no pod declares is found even though the pods are Ready", () => {
  const f = analyze(web([{ containerPort: 80 }], [{ port: 80, targetPort: 8081 }]), now).findings.find((x) => x.owner === "Service/web")
  expect(f?.what).toContain("targetPort 8081")
  expect(f?.evidence).toContain("declare 80")
})
test("no false alarm: the port is declared, named, defaulted to the service port, or the pods declare nothing", () => {
  const none = (x: unknown) => expect(analyze(x as never, now).findings.find((f) => f.owner === "Service/web")).toBeUndefined()
  none(web([{ containerPort: 8081 }], [{ port: 80, targetPort: 8081 }]))
  none(web([{ name: "http", containerPort: 80 }], [{ port: 80, targetPort: "http" }]))
  none(web([{ containerPort: 80 }], [{ port: 80 }]))
  none(web(undefined, [{ port: 80, targetPort: 8081 }])) // ports are optional: no declaration, no claim
})

// found by stand F: a suspended CronJob creates no Job, fails nowhere and leaves no error, so nothing in the old analyzers saw it
test("a suspended CronJob is raised, a running one is not", () => {
  const cron = (suspend: boolean) => ({ items: [{ kind: "CronJob", metadata: meta("cleanup-old"), spec: { schedule: "*/10 * * * *", suspend, jobTemplate: { spec: { template: { spec: { containers: [{ image: "busybox:1.36" }] } } } } } }] })
  const f = analyze(cron(true), now).findings.find((x) => x.owner === "CronJob/cleanup-old")
  expect(f?.what).toContain("suspended")
  expect(f?.severity).toBe("warning")
  expect(analyze(cron(false), now).findings.find((x) => x.owner === "CronJob/cleanup-old")).toBeUndefined()
})

// found by stand E scored with structured CAUSE lines: the agent never named the missing ServiceAccount because no analyzer read the ReplicaSet's ReplicaFailure
test("a Deployment whose ReplicaSet cannot create pods is raised with the refusal text", () => {
  const rs = (revision: string, conditions: unknown[]) => ({ kind: "ReplicaSet", metadata: meta(`ledger-api-${revision}`, { ownerReferences: owner("Deployment", "ledger-api"), annotations: { "deployment.kubernetes.io/revision": revision } }), status: { conditions } })
  const failed = [{ type: "ReplicaFailure", status: "True", reason: "FailedCreate", message: 'pods "x" is forbidden: error looking up service account demo/ledger-sa: serviceaccount "ledger-sa" not found' }]
  const f = analyze({ items: [{ kind: "Deployment", metadata: meta("ledger-api"), spec: { replicas: 2 }, status: {} }, rs("1", failed)] }, now).findings.find((x) => x.what === "no pod can be created")
  expect(f?.owner).toBe("Deployment/ledger-api")
  expect(f?.evidence).toContain("ledger-sa")
  // an old ReplicaSet that failed, replaced by a healthy newer one, is history
  const old = analyze({ items: [{ kind: "Deployment", metadata: meta("ledger-api"), spec: { replicas: 2 }, status: {} }, rs("1", failed), rs("2", [])] }, now).findings.find((x) => x.what === "no pod can be created")
  expect(old).toBeUndefined()
})
