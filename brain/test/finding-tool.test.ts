import { expect, test } from "bun:test"
import finding from "../tool/finding"
import { tempRoot } from "./helpers"

const ctx = (agent: string, sessionID = "s") => ({ agent, sessionID, ask: async () => {} }) as never

test("the tool records, lists, shows disagreements, refuses a bare 'observed', and settles", async () => {
  const root = await tempRoot()
  const saved = process.env.HM_INCIDENTS_DB
  process.env.HM_INCIDENTS_DB = `${root.root}/incidents.db`
  try {
    const base = { subject: "Deployment/llm-serving", kind: "remedy" as const }
    const refused = await finding.execute({ action: "record", ...base, claim: "a rollback restores service", status: "observed" } as never, ctx("DevOps"))
    expect(refused.output).toContain("must show what was observed")
    const a = await finding.execute({ action: "record", ...base, claim: "no revision is healthy: a rollback cures nothing", evidence: [{ type: "command", ref: "kubectl rollout history deploy/llm-serving --revision=1" }] } as never, ctx("SRE"))
    const b = await finding.execute({ action: "record", ...base, claim: "a rollback restores the last working revision", status: "inferred", evidence: [{ type: "record", ref: "INC-0005" }] } as never, ctx("DevOps"))
    expect(a.output).toContain("recorded F-")
    const all = await finding.execute({ action: "list" } as never, ctx("Cloud God"))
    expect(all.output).toStartWith("NEEDS RECONCILIATION (1)")
    const only = await finding.execute({ action: "conflicts" } as never, ctx("Cloud God"))
    expect(only.output).toContain("a rollback cures nothing")
    expect(only.output).toContain("restores the last working revision")
    const idB = (b.metadata as { id: string }).id
    const closed = await finding.execute({ action: "settle", id: idB, outcome: "rejected", note: "every revision was read: none is healthy" } as never, ctx("Cloud God"))
    expect(closed.output).toContain("is now rejected")
    expect((await finding.execute({ action: "conflicts" } as never, ctx("Cloud God"))).output).toContain("No disagreements")
    expect((await finding.execute({ action: "settle", id: idB } as never, ctx("Cloud God"))).output).toContain("settle needs")
    const status = await finding.execute({ action: "record", ...base, claim: "I declare this validated now", status: "validated" } as never, ctx("SRE"))
    expect(status.output).toContain("Error")
  } finally {
    saved === undefined ? delete process.env.HM_INCIDENTS_DB : (process.env.HM_INCIDENTS_DB = saved)
    await root.cleanup()
  }
})
