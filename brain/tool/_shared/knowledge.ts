import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { englishFor } from "./terms-uk"

// The knowledge base: reference documents per domain (brain/knowledge/<domain>/*.md). It is searched, not loaded into the prompt, because
// every token of a prompt is paid for on every request. A specialist asks for its own domain; Cloud God asks across all of them.
export const DOMAINS = ["sre", "finops", "mlops", "devops", "cloud"] as const
export type Hit = { source: string; heading: string; text: string; score: number }

const root = () => process.env.NAMI_KNOWLEDGE_DIR ?? path.join(import.meta.dir, "..", "..", "knowledge")
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]{1,}/gu) ?? []
const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "are", "you", "how", "what", "when", "use", "not", "але", "для", "що", "як", "на", "та", "це"])

function sections(file: string): { heading: string; text: string }[] {
  const body = readFileSync(file, "utf8")
  const out: { heading: string; text: string }[] = []
  let heading = path.basename(file, ".md")
  let buffer: string[] = []
  const flush = () => buffer.join("\n").trim() && out.push({ heading, text: buffer.join("\n").trim() })
  for (const line of body.split("\n")) {
    const h = /^#{1,3}\s+(.*)$/.exec(line)
    if (h) {
      flush()
      heading = h[1]!
      buffer = []
    } else buffer.push(line)
  }
  flush()
  return out
}

export function search(query: string, domain?: string, limit = 4, dir = root()): Hit[] {
  const asked = words(query).filter((w) => !STOP.has(w))
  // a Ukrainian word also searches for the English terms the notes use for it
  const terms = [...new Set([...asked, ...englishFor(asked)])]
  if (!terms.length) return []
  const domains = domain && domain !== "all" ? [domain] : readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory())
  const hits: Hit[] = []
  for (const d of domains) {
    let files: string[] = []
    try {
      files = readdirSync(path.join(dir, d)).filter((f) => f.endsWith(".md"))
    } catch {}
    for (const f of files) {
      for (const s of sections(path.join(dir, d, f))) {
        const haystack = words(s.text)
        const title = words(s.heading + " " + f)
        // a term counts by how often it occurs (damped), and a match in the heading or file name counts more
        const score = terms.reduce((sum, t) => sum + Math.min(3, haystack.filter((w) => w === t || w.startsWith(t)).length) + (title.some((w) => w.startsWith(t)) ? 3 : 0), 0)
        if (score > 0) hits.push({ source: `${d}/${f}`, heading: s.heading, text: s.text, score })
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}
