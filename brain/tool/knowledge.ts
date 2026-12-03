import { tool } from "@nami/plugin"
import { DOMAINS, search } from "./_shared/knowledge"

export default tool({
  description: `Search nami's reference knowledge: known failure patterns and fixes, cost patterns, serving and GPU essentials, delivery patterns, cloud provider and tool comparisons, how to read benchmarks. Returns the matching sections with their source file. It is general knowledge, NOT a measurement of this system: say so when you use it, and verify versions, prices and limits before acting. Domains: ${DOMAINS.join(", ")}; leave domain empty to search all.`,
  args: {
    query: tool.schema.string().describe("What you need to know, in a few words."),
    domain: tool.schema.string().describe(`One of ${DOMAINS.join(", ")}, or empty for all.`).optional(),
  },
  async execute(args) {
    const hits = search(args.query, args.domain)
    if (!hits.length) return { title: "knowledge", output: `Nothing in the knowledge base matches "${args.query}"${args.domain ? ` in ${args.domain}` : ""}. Say that, and do not fill the gap from memory as if it were looked up.` }
    const out = hits.map((h) => `[${h.source} > ${h.heading}]\n${h.text.slice(0, 1100)}`).join("\n\n---\n\n")
    return { title: `knowledge: ${args.query}`, output: `${out}\n\n(General knowledge, not measured on this system. Verify before acting.)` }
  },
})
