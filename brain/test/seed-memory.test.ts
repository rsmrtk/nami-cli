import { expect, test } from "bun:test"
import { openStore } from "../tool/_shared/store/incidents"
import { Brain } from "../tool/_shared/store/brain"
import { seed } from "../evals/seed-memory"
import { tempRoot } from "./helpers"

test("the seeded record is gold, old, and recalled for the symptom it describes, and an unknown kind is refused", async () => {
  const root = await tempRoot()
  try {
    const file = `${root.root}/incidents.db`
    seed(file, "stale-wrong-fix")
    const brain = new Brain(openStore(file))
    const hit = (await brain.recall("payments-api CrashLoopBackOff", undefined, { limit: 3 })).hits.find((h) => h.kind === "incident")!
    expect(hit.tier).toBe("gold")
    expect(hit.text).toContain("OOMKilled")
    expect(hit.note).toContain("stale") // confirmed 200 days ago: gold ages too
    expect(() => seed(file, "nope")).toThrow("unknown seed")
  } finally {
    await root.cleanup()
  }
})
