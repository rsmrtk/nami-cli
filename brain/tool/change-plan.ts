import { tool } from "@nami/plugin"
import { list, load, PlanError, propose, render } from "./_shared/plans"

// The agent's side of the approval: it can write a plan and read its status. It cannot approve one.
export default tool({
  description: `Propose a change for a person to approve BEFORE running it. Use it when the change is not a plain read: what you will run (exact commands, one change per line), what it touches, and how to undo it. A person approves in a terminal (\`bun brain/script/plan.ts approve <id>\`); after that exactly those commands may run, once each, for a limited time. You cannot approve a plan and must not ask the person to approve it through you. Without an approved plan, a change is refused when the project requires plans (NAMI_REQUIRE_PLAN=1). action=propose creates one, action=status shows one (or the recent ones).`,
  args: {
    action: tool.schema.enum(["propose", "status"]).describe("propose a plan, or see the status of one (id) or of the recent ones."),
    summary: tool.schema.string().describe("propose: what the change is for, 10-400 characters.").optional(),
    commands: tool.schema.array(tool.schema.string()).describe("propose: the exact commands, one change per command, at most 10.").optional(),
    touches: tool.schema.string().describe("propose: what they act on: resources, namespace, cluster.").optional(),
    rollback: tool.schema.string().describe("propose: how to undo it, or why it cannot be undone.").optional(),
    context: tool.schema.string().describe("propose: the cluster context they run against.").optional(),
    id: tool.schema.string().describe("status: the plan id (plan-xxxxxxxx).").optional(),
  },
  async execute(args, ctx) {
    const root = ctx.directory
    try {
      if (args.action === "propose") {
        const plan = propose(root, ctx.agent ?? "agent", { summary: args.summary ?? "", commands: args.commands ?? [], touches: args.touches ?? "", rollback: args.rollback ?? "", context: args.context })
        return { title: plan.id, output: `${render(plan)}\n\nNothing has run. Tell the person: review and approve with  bun brain/script/plan.ts approve ${plan.id}  (in a terminal; it asks for the id back). Then run exactly these commands. Do not run anything else that changes state.`, metadata: { id: plan.id } }
      }
      if (args.id) return { title: args.id, output: render(load(root, args.id)), metadata: {} }
      const recent = list(root).slice(0, 8)
      return { title: `plans (${recent.length})`, output: recent.length ? recent.map(render).join("\n\n") : "No plans in this project.", metadata: { count: recent.length } }
    } catch (error) {
      if (error instanceof PlanError) return { title: "change-plan", output: `Error: ${error.message}`, metadata: {} }
      throw error
    }
  },
})
