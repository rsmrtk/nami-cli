import { tool } from "@nami/plugin"
import { conflicts, FindingError, list, record, render, settle, KINDS, EVIDENCE_TYPES } from "./_shared/findings"
import { openStore } from "./_shared/store/incidents"

// How specialists hand back what they found, and how the one who asked joins it. See _shared/findings.ts for the reasons.
export default tool({
  description: `Structured findings shared between agents. A specialist records each finding that someone else may rely on (action=record): a subject (Deployment/llm-serving, namespace/demo), a kind (${KINDS.join(", ")}), one claim, whether it was observed (and then it must carry the command, record, file or metric it was seen in) or inferred (and then from what), what it could not check. The one who asked reads them together (action=list) and asks where specialists disagree (action=conflicts): two claims about the same subject and kind from different agents are shown side by side and must be resolved from the evidence, not averaged. A finding shown wrong is closed with action=settle and a reason. Nobody here can mark a finding validated: only a person does. Findings are shared across the agents of a task, not memory: use brain for what should outlive it.`,
  args: {
    action: tool.schema.enum(["record", "list", "conflicts", "settle"]).describe("record one finding, list recent findings, show disagreements, or close one."),
    subject: tool.schema.string().describe("record/list: what it is about, e.g. Deployment/llm-serving.").optional(),
    kind: tool.schema.enum(KINDS).describe("record: what kind of claim.").optional(),
    claim: tool.schema.string().describe("record: ONE claim in a sentence (8-600 characters).").optional(),
    status: tool.schema.enum(["observed", "inferred"]).describe("record: observed needs evidence of a command, record, file or metric; inferred needs what it came from. Default observed.").optional(),
    evidence: tool.schema
      .array(tool.schema.object({ type: tool.schema.enum(EVIDENCE_TYPES), ref: tool.schema.string(), observed_at: tool.schema.string().optional(), excerpt: tool.schema.string().optional() }))
      .describe("record: what it rests on. ref is the command that was run, the incident or finding id, the file path, or the metric query.")
      .optional(),
    could_not_check: tool.schema.array(tool.schema.string()).describe("record: what you did not or could not check.").optional(),
    stated_confidence: tool.schema.enum(["low", "medium", "high"]).describe("record: how sure you say you are. It is what you say, not a measure of correctness.").optional(),
    since_minutes: tool.schema.number().describe("list/conflicts: how far back to look. Default 180.").optional(),
    id: tool.schema.string().describe("settle: the finding to close.").optional(),
    outcome: tool.schema.enum(["rejected", "deprecated"]).describe("settle: rejected (shown wrong) or deprecated (replaced).").optional(),
    note: tool.schema.string().describe("settle: why.").optional(),
    superseded_by: tool.schema.string().describe("settle: the finding that replaces it, when there is one.").optional(),
  },
  async execute(args, ctx) {
    const db = openStore().db
    try {
      if (args.action === "record") {
        const f = record(db, { session_id: ctx.sessionID, agent: ctx.agent }, args)
        return { title: `finding ${f.id}`, output: `recorded ${f.id} [${f.status}] about ${f.subject} (${f.kind}). It is visible to the other agents of this task (finding list).`, metadata: { id: f.id } }
      }
      if (args.action === "settle") {
        if (!args.id || !args.outcome) return { title: "finding", output: "Error: settle needs id and outcome.", metadata: {} }
        const f = settle(db, args.id, args.outcome, args.note ?? "", args.superseded_by ?? "")
        return { title: `finding ${f.id}`, output: `${f.id} is now ${f.status}: ${f.note}`, metadata: { id: f.id } }
      }
      const found = list(db, { subject: args.subject, sinceMinutes: args.since_minutes })
      const text = args.action === "conflicts" ? (conflicts(found).length ? render(found.filter((f) => conflicts(found).some((c) => c.subject === f.subject && c.kind === f.kind)), conflicts(found)) : "No disagreements: no two agents made different claims about the same subject and kind.") : render(found, conflicts(found))
      return { title: `findings (${found.length})`, output: text, metadata: { count: found.length, conflicts: conflicts(found).length } }
    } catch (error) {
      if (error instanceof FindingError) return { title: "finding refused", output: `Error: ${error.message}`, metadata: {} }
      throw error
    }
  },
})
