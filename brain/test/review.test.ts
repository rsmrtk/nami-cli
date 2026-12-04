import { expect, test } from "bun:test"
import { openStore } from "../tool/_shared/store/incidents"
import { Brain } from "../tool/_shared/store/brain"
import { pending } from "../script/review"
import { tempRoot } from "./helpers"

test("the queue holds incidents that state a cause and nobody confirmed, and unconfirmed lessons; confirming empties it", async () => {
  const root = await tempRoot()
  const saved = process.env.HM_INCIDENTS_DB
  process.env.HM_INCIDENTS_DB = `${root.root}/incidents.db`
  try {
    const store = openStore()
    const brain = new Brain(store)
    const a = store.open({ title: "llm-serving never Ready" } as never)
    const b = store.open({ title: "no cause yet" } as never)
    store.update(a.id, { root_cause: "readiness checks a file nothing creates" } as never)
    brain.learn("a lesson about readiness probes on files that no volume provides")
    const before = pending(brain)
    expect(before.incidents.map((i) => i.title)).toEqual(["llm-serving never Ready"]) // no cause, nothing to confirm
    expect(before.lessons).toHaveLength(1)
    brain.confirmIncident(a.id)
    brain.promote(before.lessons[0]!.id)
    const after = pending(brain)
    expect(after.incidents).toHaveLength(0)
    expect(after.lessons).toHaveLength(0)
    expect(b.id).toBeTruthy()
  } finally {
    saved === undefined ? delete process.env.HM_INCIDENTS_DB : (process.env.HM_INCIDENTS_DB = saved)
    await root.cleanup()
  }
})
