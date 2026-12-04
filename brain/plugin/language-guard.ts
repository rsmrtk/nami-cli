import type { Plugin } from "@nami/plugin"
import path from "node:path"
import { cleanLanguage } from "../tool/_shared/language"

// Every answer is cleaned before it is shown and saved: stray Chinese removed at once (cheap, in-process), then Ukrainian
// spelling checked against a real dictionary in a helper process that starts on the first answer and stops when idle.
// If the helper cannot start (no bun, no dictionary) or is slow, the answer is kept as the first pass left it.
type Helper = { proc: ReturnType<typeof Bun.spawn>; ready: Promise<void>; waiting: Map<number, (text: string) => void> }
let helper: Helper | undefined
let next = 0
let idle: ReturnType<typeof setTimeout> | undefined
let disabledUntil = 0 // after the helper dies without answering, do not respawn it for every answer

function start(): Helper | undefined {
  const bun = Bun.which("bun") ?? process.execPath
  const waiting = new Map<number, (text: string) => void>()
  const proc = Bun.spawn([bun, path.join(import.meta.dir, "..", "tool", "_shared", "language-worker.ts")], { stdin: "pipe", stdout: "pipe", stderr: "ignore" })
  proc.unref()
  let signal: () => void = () => {}
  const ready = new Promise<void>((resolve) => (signal = resolve))
  void (async () => {
    let buffer = ""
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      buffer += new TextDecoder().decode(chunk)
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const message = JSON.parse(buffer.slice(0, end)) as { ready?: boolean; id?: number; text?: string }
        buffer = buffer.slice(end + 1)
        if (message.ready) signal()
        else if (message.id !== undefined) waiting.get(message.id)?.(message.text ?? "")
      }
    }
    helper = undefined
    signal()
    waiting.forEach((done) => done(""))
  })()
  return { proc, ready, waiting }
}

async function check(text: string): Promise<string> {
  if (Date.now() < disabledUntil) return text
  helper ??= start()
  const h = helper
  if (!h) return text
  const id = next++
  const answer = new Promise<string>((resolve) => h.waiting.set(id, resolve))
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<string>((resolve) => (timer = setTimeout(() => resolve(""), 15000)))
  try {
    await Promise.race([h.ready, limit])
    ;(h.proc.stdin as { write(data: string): number; flush(): void }).write(JSON.stringify({ id, text }) + "\n")
    ;(h.proc.stdin as { flush(): void }).flush()
    const fixed = await Promise.race([answer, limit])
    if (!fixed) disabledUntil = Date.now() + 600_000
    return fixed || text
  } catch {
    disabledUntil = Date.now() + 600_000
    helper = undefined
    return text
  } finally {
    clearTimeout(timer)
    h.waiting.delete(id)
    rearm(h)
  }
}

function rearm(h: Helper) {
  clearTimeout(idle)
  idle = setTimeout(() => {
    h.proc.kill()
    helper = undefined
  }, 600_000)
  idle.unref?.()
}

// What the agent WRITES INTO the record (brain notes, to-dos, causes, cases) is read by people later, so it gets the same cleaning as an answer.
// The tools are named, not guessed: a shell command or a file path must never be rewritten.
const RECORD_TOOLS = new Set(["brain", "log-case", "log-incident"])

export const LanguageGuard: Plugin = async () => {
  // measured: the first answer of a session waited 2.6 s for the dictionary helper to start (later ones 0 ms). Start it now, in the background,
  // so by the time the first answer is written it is already up.
  try {
    helper ??= start()
    if (helper) rearm(helper)
  } catch {}
  return hooks
}

const hooks = {
  "tool.execute.before": async (input, output) => {
    if (!RECORD_TOOLS.has(input.tool)) return
    const args = output.args as Record<string, unknown> | undefined
    if (!args) return
    for (const [key, value] of Object.entries(args)) {
      if (typeof value !== "string" || value.length < 3) continue
      const first = cleanLanguage(value)
      args[key] = /[іїєґІЇЄҐ]/.test(first) || /[\u0400-\u04FF]/.test(first) ? await check(first).catch(() => first) : first
    }
  },
  "experimental.text.complete": async (_input, output) => {
    const first = cleanLanguage(output.text)
    // only Ukrainian text is worth a dictionary round trip
    output.text = /[іїєґІЇЄҐ]/.test(first) || /[Ѐ-ӿ]/.test(first) ? await check(first).catch(() => first) : first
  },
} satisfies Awaited<ReturnType<Plugin>>
