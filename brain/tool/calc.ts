import { tool } from "@nami/plugin"
import { run, show } from "./_shared/calc"

export default tool({
  description: `Exact arithmetic. Use it for EVERY sum, product, ratio, percentage and capacity or cost figure that goes into an answer: language models add and multiply unreliably, and a wrong total in a cost table is a wrong answer. Give one line per step, as 'name = expression'; later lines can use earlier names, so the working is shown and checkable. Operators + - * / ^ % and parentheses; functions ceil, floor, round(x, digits), min, max, sqrt, abs, log2, log10, ln. Example: ['gpus = ceil(150*1800/9000/0.8)', 'month = gpus*730*1.7662'].`,
  args: {
    lines: tool.schema.array(tool.schema.string()).describe("Lines to evaluate in order: 'expression' or 'name = expression'."),
  },
  async execute(args) {
    const results = run(args.lines)
    const output = results.map((r) => (r.error ? `${r.line}   ERROR: ${r.error}` : `${r.name ? `${r.name} = ` : ""}${r.line.replace(/^[A-Za-z_][A-Za-z_0-9]*\s*=\s*/, "")}  =  ${show(r.value!)}`)).join("\n")
    return { title: `calc (${results.length} lines)`, output }
  },
})
