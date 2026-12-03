import type { Plugin } from "@nami/plugin"
import { moneyFigures, tableTotalIssues } from "../tool/_shared/numbers"

// A prompt asks the agent to use `calc` and `aws-price`; this plugin checks that it did. An answer with money figures gets a
// line from the CODE, not the model: how many `calc` calls and which `aws-price` lookups this session really made, and any
// table whose total does not add up. The answer itself is never rewritten.
const used = new Map<string, { calc: number; prices: Set<string> }>()

export const NumberGuard: Plugin = async () => ({
  "tool.execute.after": async (input) => {
    if (input.tool !== "calc" && input.tool !== "aws-price") return
    const session = used.get(input.sessionID) ?? { calc: 0, prices: new Set<string>() }
    used.set(input.sessionID, session)
    if (used.size > 200) used.delete(used.keys().next().value!) // sessions end without notice: keep the newest 200
    if (input.tool === "calc") session.calc++
    else for (const t of ((input.args as { instance_types?: string[] })?.instance_types ?? [])) session.prices.add(t.toLowerCase())
  },
  "experimental.text.complete": async (input, output) => {
    if (moneyFigures(output.text) < 3) return
    const session = used.get(input.sessionID) ?? { calc: 0, prices: new Set<string>() }
    const ukrainian = /[Ѐ-ӿ]/.test(output.text)
    const notes = [
      session.calc === 0
        ? ukrainian ? "⚠ у цій сесії не було жодного виклику calc: суми й множення не перевірені кодом" : "⚠ calc was not called in this session: sums and products are not checked by code"
        : ukrainian ? `✓ calc викликано ${session.calc} разів` : `✓ calc called ${session.calc} times`,
      session.prices.size === 0
        ? ukrainian ? "⚠ aws-price не викликався: ціни EC2 тут не звірені з джерелом (з пам'яті моделі)" : "⚠ aws-price was not called: EC2 prices here are not checked against a source (from the model's memory)"
        : ukrainian ? `✓ ціни звірено через aws-price для: ${[...session.prices].join(", ")} (інше в тексті, наприклад EBS, NAT, Bedrock, лишається оцінкою)` : `✓ prices checked with aws-price for: ${[...session.prices].join(", ")} (anything else, such as EBS, NAT, Bedrock, remains an estimate)`,
      ...tableTotalIssues(output.text).map((issue) => (ukrainian ? `⚠ таблиця не сходиться: ${issue}` : `⚠ table does not add up: ${issue}`)),
    ]
    output.text += `\n\n---\n${ukrainian ? "Перевірка (робить код, не модель)" : "Check (done by code, not the model)"}:\n${notes.map((n) => `- ${n}`).join("\n")}`
  },
})
