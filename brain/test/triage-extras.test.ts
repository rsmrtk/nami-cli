import { expect, test } from "bun:test"
import { declaredFor, parseIntent } from "../tool/_shared/intent"
import { recentChanges, renderChanges } from "../tool/_shared/triage-changes"

const now = Date.parse("2026-12-04T15:00:00Z")
const ago = (m: number) => new Date(now - m * 60_000).toISOString()
const dep = (name: string, fields: Record<string, unknown>[]) => ({ kind: "Deployment", metadata: { name, managedFields: fields } })

test("recent changes: what a person or a pipeline wrote, newest first, without the controllers talking to themselves", () => {
  const changes = recentChanges(
    [
      dep("release-web", [{ manager: "kubectl-set", operation: "Update", time: ago(12) }, { manager: "kube-controller-manager", operation: "Update", time: ago(1), subresource: "status" }]),
      dep("report-batch", [{ manager: "kubectl-patch", operation: "Update", time: ago(200) }, { manager: "nami-eval-reset-stand", operation: "Update", time: ago(40) }]),
      dep("old", [{ manager: "kubectl", operation: "Update", time: ago(5000) }]),
      { kind: "Pod", metadata: { name: "made-by-controller", ownerReferences: [{ kind: "ReplicaSet" }], managedFields: [{ manager: "kubectl", time: ago(2) }] } },
      { kind: "Node", metadata: { name: "n1", managedFields: [{ manager: "kubectl", time: ago(3) }] } },
    ],
    now,
  )
  expect(changes.map((c) => `${c.object} ${c.manager} ${c.agoMinutes}`)).toEqual(["Deployment/release-web kubectl-set 12", "Deployment/report-batch nami-eval-reset-stand 40", "Deployment/report-batch kubectl-patch 200"])
  const text = renderChanges(changes)
  expect(text).toContain("Deployment/release-web: kubectl-set (Update) 12 min ago")
  expect(text).toContain("3 h 20 min ago")
  expect(text).toContain("candidate trigger, not a proven one")
  expect(renderChanges([])).toContain("none recorded")
})

test("intent: an exception needs a match, a reason, an owner and an end date; anything less is reported and not applied", () => {
  const ok = parseIntent("intentional:\n  - match: Deployment/web-ok\n    reason: load generator\n    owner: sre\n    until: 2026-12-31\n")
  expect(ok.problems).toEqual([])
  expect(ok.intents).toHaveLength(1)
  const bad = parseIntent("intentional:\n  - match: Deployment/web-ok\n    reason: because\n  - match: x\n    reason: r\n    owner: o\n    until: soon\n")
  expect(bad.intents).toEqual([])
  expect(bad.problems[0]).toContain("missing owner, until")
  expect(bad.problems[1]).toContain('until "soon" is not a date')
  expect(parseIntent("not: [valid").problems[0]).toContain("not valid YAML")
  expect(parseIntent("").problems).toEqual([])
})

test("intent: a glob, a word from the finding, and an end date after which the finding comes back", () => {
  const { intents } = parseIntent("intentional:\n  - match: Deployment/web-*\n    what: restart\n    reason: r\n    owner: o\n    until: 2026-12-10\n")
  expect(declaredFor("Deployment/web-ok", "restarting (Error)", intents, now)?.expired).toBe(false)
  expect(declaredFor("Deployment/web-ok", "OOMKilled", intents, now)).toBeUndefined() // another finding on the same workload is still raised
  expect(declaredFor("Deployment/api", "restarting", intents, now)).toBeUndefined()
  expect(declaredFor("Deployment/web-ok", "restarting", intents, Date.parse("2026-12-12T00:00:00Z"))?.expired).toBe(true)
})

test("a declared intention takes the finding out of the problems and into its own block; an expired one comes back with the note", async () => {
  const { analyze, render } = await import("../tool/_shared/triage")
  const deploy = { kind: "Deployment", metadata: { name: "web-ok" }, spec: { replicas: 1, template: { spec: { containers: [{ name: "c" }] } } }, status: { availableReplicas: 0, conditions: [{ type: "Progressing", status: "True" }] } }
  const live = parseIntent("intentional:\n  - match: Deployment/web-ok\n    reason: load generator\n    owner: sre\n    until: 2026-12-31\n").intents
  const t = analyze({ items: [deploy] }, now, live)
  expect(t.findings.some((f) => f.owner === "Deployment/web-ok")).toBe(false)
  expect(t.declared).toHaveLength(1)
  const text = render(t, "namespace demo")
  expect(text).toContain("DECLARED INTENTIONAL")
  expect(text).toContain("load generator (owner sre, until 2026-12-31)")
  const expired = parseIntent("intentional:\n  - match: Deployment/web-ok\n    reason: load generator\n    owner: sre\n    until: 2026-12-01\n").intents
  const t2 = analyze({ items: [deploy] }, now, expired)
  expect(t2.declared).toHaveLength(0)
  const back = t2.findings.find((f) => f.owner === "Deployment/web-ok")
  expect(back?.hint).toContain("ended 2026-12-01")
})

test("a reservation a person declared intentional is marked on the RESERVED line itself; an expired declaration says it ended", async () => {
  const { analyze, render } = await import("../tool/_shared/triage")
  const batch = { kind: "Deployment", metadata: { name: "report-batch" }, spec: { replicas: 3, template: { spec: { containers: [{ name: "app", resources: { requests: { cpu: "400m", memory: "512Mi" } } }] } } }, status: { availableReplicas: 3 } }
  const text = (until: string) => render(analyze({ items: [batch] }, now, parseIntent(`intentional:\n  - match: Deployment/report-batch\n    reason: capacity held for the quarter-end batch\n    owner: finance-platform\n    until: ${until}\n`).intents), "namespace demo")
  expect(text("2027-12-31")).toContain("Deployment/report-batch 1200m/1536Mi [DECLARED INTENTIONAL by a person: capacity held for the quarter-end batch; owner finance-platform; until 2027-12-31]")
  expect(text("2026-06-30")).toContain("a declaration that this is intentional ended 2026-06-30 (finance-platform: capacity held for the quarter-end batch); it applies no more")
  expect(text("2026-06-30")).not.toContain("DECLARED INTENTIONAL by a person")
  expect(render(analyze({ items: [batch] }, now), "namespace demo")).toContain("Deployment/report-batch 1200m/1536Mi")
  expect(render(analyze({ items: [batch] }, now), "namespace demo")).not.toContain("DECLARED")
})
