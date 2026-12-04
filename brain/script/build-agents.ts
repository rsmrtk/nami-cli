// The agent prompts share many paragraphs (the four closing headings, the language rule, the way to hand work to a specialist...). Each lives
// once in agent-src/_shared/<name>.md and agent-src/<Agent>.md refers to it as {{shared:name}}. This writes the finished prompts to agent/, which is
// what nami reads. `bun script/build-agents.ts` writes them; `--check` fails if agent/ is not what the sources produce (the test runs it).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"

const root = path.join(import.meta.dir, "..")
const src = path.join(root, "agent-src")
const out = path.join(root, "agent")

export function render(file: string): string {
  const shared = (name: string) => {
    const at = path.join(src, "_shared", `${name}.md`)
    if (!existsSync(at)) throw new Error(`${file}: no shared block "${name}"`)
    return readFileSync(at, "utf8")
  }
  return readFileSync(path.join(src, file), "utf8")
    .split("\n")
    .map((line) => line.replace(/^\{\{shared:([a-z0-9-]+)\}\}$/, (_, name) => shared(name)))
    .join("\n")
}

export const agents = () => readdirSync(src).filter((f) => f.endsWith(".md"))

if (import.meta.main) {
  const check = process.argv.includes("--check")
  let stale = 0
  for (const file of agents()) {
    const text = render(file)
    const current = existsSync(path.join(out, file)) ? readFileSync(path.join(out, file), "utf8") : undefined
    if (current === text) continue
    stale++
    if (!check) writeFileSync(path.join(out, file), text)
  }
  if (check && stale) {
    console.error(`${stale} agent prompt(s) differ from agent-src: run  bun script/build-agents.ts`)
    process.exit(1)
  }
  console.log(check ? "agent prompts match agent-src" : `${stale} agent prompt(s) rewritten`)
}
