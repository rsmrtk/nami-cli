import type { Plugin } from "@nami/plugin"
import { answerKeyVerdict } from "../tool/_shared/answer-key"

// Hides the eval stand's answer key from agents working outside the repository. See tool/_shared/answer-key.ts.
export const EvalGuard: Plugin = async (ctx) => ({
  "tool.execute.before": async (input, output) => {
    const why = answerKeyVerdict(ctx.directory, input.tool, (output.args ?? {}) as Record<string, unknown>)
    if (why) throw new Error(`Blocked: ${why}`)
  },
})
