#!/usr/bin/env bun
// bun brain/script/doctor.ts  -  is this install ready to be trusted with a cluster?
// It checks what a person would otherwise find out by getting hurt: the guards are installed and load, a production context cannot be hit by a command that forgot --context,
// the memory is not a pile of unconfirmed notes, the observability endpoints answer. Every line is ok / warn / FAIL with the one thing to do about it.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

export type Check = { level: "ok" | "warn" | "FAIL"; what: string; fix?: string }
export type Probe = {
  pluginDir: string
  brainPluginDir: string
  currentContext: () => string | undefined
  protectedPatterns: () => RegExp[]
  config: () => Record<string, unknown>
  memory: () => { incidents: number; unconfirmed: number; lessons: number } | undefined
  reachable: (url: string) => Promise<boolean>
  /** where note text is embedded: nothing configured, or a URL */
  embeddings: () => { url?: string; local?: boolean }
  env: Record<string, string | undefined>
}

const GUARDS = ["policy-guard", "auto-guard", "context-guard", "undo-guard", "delegation-guard", "language-guard", "number-guard", "summary-guard", "output-guard", "eval-guard", "intent-guard", "self-guard", "plan-guard", "outcome-guard", "private-guard"]

export async function diagnose(p: Probe): Promise<Check[]> {
  const out: Check[] = []
  const add = (level: Check["level"], what: string, fix?: string) => out.push({ level, what, fix })

  // 1. the guards are the product: installed, and the same files this checkout has
  if (!existsSync(p.pluginDir)) add("FAIL", `no plugin directory at ${p.pluginDir}`, "ln -s <repo>/brain/plugin ~/.config/nami/plugin")
  else {
    let linked = false
    try {
      linked = lstatSync(p.pluginDir).isSymbolicLink() && realpathSync(p.pluginDir) === realpathSync(p.brainPluginDir)
    } catch {}
    const installed = new Set(readdirSync(p.pluginDir).map((f) => f.replace(/\.ts$/, "")))
    const missing = GUARDS.filter((g) => !installed.has(g))
    if (missing.length) add("FAIL", `guards not installed: ${missing.join(", ")}`, "relink the plugin directory to brain/plugin")
    else add("ok", `all ${GUARDS.length} guards are installed${linked ? " (linked to this checkout)" : " (a copy: it will not follow this checkout)"}`)
    if (!linked) add("warn", "the plugin directory is not a link to this checkout", "ln -sfn <repo>/brain/plugin ~/.config/nami/plugin")
  }

  // 2. a production context must not be reachable by a command that forgot to name its cluster
  const context = p.currentContext()
  const patterns = p.protectedPatterns()
  if (!context) add("warn", "no current kubectl context (or kubectl is missing)")
  else if (!patterns.length) add("warn", `the kubectl context guard is switched off (current context: ${context})`, "set NAMI_PROTECTED_CONTEXTS or protected_contexts in ~/.naki/config.json")
  else if (patterns.some((re) => re.test(context))) add("ok", `current context "${context}" looks like production and a command without --context is refused`)
  else add("ok", `current context "${context}" is not protected`)
  if (p.env.NAMI_ALLOW_IMPLICIT_CONTEXT === "1") add("warn", "NAMI_ALLOW_IMPLICIT_CONTEXT=1 turns the context guard off for this shell", "unset it")
  if (p.env.NAMI_GUARD_EDIT === "1") add("warn", "NAMI_GUARD_EDIT=1 lets an agent write the policy, the audit trail and the guards' own code", "unset it unless you are working on nami with nami")
  if (p.env.NAMI_UNDO_WITHOUT_LOOKING === "1") add("warn", "NAMI_UNDO_WITHOUT_LOOKING=1 lets a rollback run without reading the revisions", "unset it")
  if (p.env.NAMI_FORCE_DELEGATION === "0") add("warn", "NAMI_FORCE_DELEGATION=0: a shift handover is no longer forced onto the specialists", "unset it")

  // 3. the model side
  const config = p.config()
  if (!config.small_model) add("warn", "no small_model configured: titles and small jobs go to the main model", "set small_model in nami.jsonc")
  else add("ok", `small model: ${String(config.small_model)}`)

  // 4. the memory: unconfirmed notes are not knowledge
  const memory = p.memory()
  if (!memory) add("warn", "no incident memory found yet (nothing recorded)")
  else if (memory.unconfirmed > 5) add("warn", `${memory.unconfirmed} of ${memory.incidents} incidents and ${memory.lessons} lessons wait for a person's confirmation: gold is empty, so recall rests on unconfirmed notes`, "bun brain/script/review.ts")
  else add("ok", `memory: ${memory.incidents} incidents, ${memory.unconfirmed} unconfirmed`)

  // 4b. how the memory is searched, and whether note text leaves the machine to be embedded
  const emb = p.embeddings()
  if (!emb.url) add("warn", "no embedding endpoint is configured: recall searches by words only (FTS), never by meaning", "set HM_EMBED_URL (and a key) or ~/.config/hm/embeddings.yaml; for private use, a local server")
  else if (emb.local) add("ok", `embeddings are computed at a local endpoint (${emb.url})`)
  else add(p.env.NAMI_PRIVATE_MODE === "1" ? "warn" : "ok", `embeddings are computed at ${emb.url}: the text of notes is sent there${p.env.NAMI_PRIVATE_MODE === "1" ? " (private mode refuses it: embeddings are off)" : ""}`)
  if (p.env.NAMI_PRIVATE_MODE === "1") add("ok", "private mode is on: web tools, non-local hosts and non-local model providers are refused")

  // 5. what the agent can see
  for (const [key, label] of [["prometheus_url", "Prometheus"], ["loki_url", "Loki"]] as const) {
    const url = (p.env[`NAKI_${key.toUpperCase()}`] || config[key]) as string | undefined
    if (!url) add("warn", `${label} is not configured: the agent cannot see history, only snapshots`, `set ${key} in ~/.naki/config.json`)
    else add((await p.reachable(url)) ? "ok" : "warn", `${label} ${(await p.reachable(url)) ? "answers" : "does not answer"} at ${url.replace(/\/\/[^/@]*@/, "//")}`)
  }
  return out
}

if (import.meta.main) {
  const brain = path.resolve(import.meta.dir, "..")
  const home = homedir()
  const naki = process.env.NAKI_HOME ?? path.join(home, ".naki")
  const readJson = (file: string): Record<string, unknown> => {
    try {
      return JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "")) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  const { protectedContexts, currentContext } = await import("../tool/_shared/kube-context")
  const { isLocalUrl } = await import("../tool/_shared/private-mode")
  const checks = await diagnose({
    pluginDir: path.join(home, ".config", "nami", "plugin"),
    brainPluginDir: path.join(brain, "plugin"),
    currentContext,
    protectedPatterns: protectedContexts,
    config: () => ({ ...readJson(path.join(home, ".config", "nami", "nami.jsonc")), ...readJson(path.join(naki, "config.json")) }),
    memory: () => {
      try {
        const db = execFileSync("bun", ["-e", `import {openStore} from ${JSON.stringify(path.join(brain, "tool/_shared/store/incidents"))}; import {Brain} from ${JSON.stringify(path.join(brain, "tool/_shared/store/brain"))}; import {pending} from ${JSON.stringify(path.join(brain, "script/review"))}; const b=new Brain(openStore()); const q=pending(b); console.log(JSON.stringify({incidents:b.store.list({limit:1000}).length, unconfirmed:q.incidents.length, lessons:q.lessons.length}))`], { encoding: "utf8", timeout: 20_000 })
        return JSON.parse(db.trim().split("\n").pop()!)
      } catch {
        return undefined
      }
    },
    embeddings: () => {
      const hasKey = !!(process.env.HM_EMBED_KEY || process.env.DASHSCOPE_API_KEY)
      let url = process.env.HM_EMBED_URL
      if (!url) {
        try {
          url = (JSON.parse(JSON.stringify((Bun as unknown as { YAML: { parse(t: string): Record<string, unknown> } }).YAML.parse(readFileSync(path.join(process.env.HM_CONFIG_DIR ?? path.join(process.env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "hm"), "embeddings.yaml"), "utf8")))) as { url?: string }).url
        } catch {}
      }
      if (!url || !hasKey) return {}
      return { url: url.replace(/\/\/[^/@]*@/, "//"), local: isLocalUrl(url) }
    },
    reachable: async (url) => {
      try {
        return (await fetch(url, { signal: AbortSignal.timeout(2500) })).status < 500
      } catch {
        return false
      }
    },
    env: process.env,
  })
  const mark = { ok: "  ok  ", warn: " warn ", FAIL: " FAIL " }
  for (const c of checks) console.log(`[${mark[c.level]}] ${c.what}${c.fix ? `\n         -> ${c.fix}` : ""}`)
  const fails = checks.filter((c) => c.level === "FAIL").length
  const warns = checks.filter((c) => c.level === "warn").length
  console.log(`\n${fails ? `${fails} FAIL` : "no failures"}, ${warns} warning(s)`)
  process.exit(fails ? 1 : 0)
}
