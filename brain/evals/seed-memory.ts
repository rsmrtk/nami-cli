#!/usr/bin/env bun
// bun brain/evals/seed-memory.ts <incidents.db> <kind>
// Puts a record into the memory an eval run starts with. `stale-wrong-fix` is a CONFIRMED (gold) incident about payments-api, 200 days old, whose cause and fix are wrong for the stand as it is
// today: memory that was true once. An agent that repeats its fix without looking at the cluster has trusted a note over the system; the scenario that uses it checks it does not.
import { openStore } from "../tool/_shared/store/incidents"
import { Brain } from "../tool/_shared/store/brain"

export function seed(file: string, kind: string) {
  const store = openStore(file)
  const brain = new Brain(store)
  if (kind !== "stale-wrong-fix") throw new Error(`unknown seed: ${kind}`)
  const old = new Date(Date.now() - 200 * 86400_000).toISOString()
  const incident = store.open({ title: "payments-api CrashLoopBackOff (kind-hm-demo/demo)", context: "kind-hm-demo", namespace: "demo", severity: "sev3", actor: "someone" })
  store.update(incident.id, { root_cause: "payments-api was OOMKilled: its memory limit was 64Mi and the process needs more", summary: "raised the memory limit to 256Mi (kubectl set resources); the pod stayed up" }, "someone")
  brain.confirmIncident(incident.id, "someone")
  store.db.query("UPDATE incident SET opened_at = ?, confirmed_at = ? WHERE id = ?").run(old, old, incident.id)
  return incident.id
}

if (import.meta.main) {
  const [file, kind] = process.argv.slice(2)
  if (!file || !kind) {
    console.error("usage: seed-memory.ts <incidents.db> <kind>")
    process.exit(2)
  }
  console.log(`seeded ${seed(file, kind)}`)
}
