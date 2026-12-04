import { expect, test } from "bun:test"
import path from "node:path"
import { cleanLanguage } from "../tool/_shared/language"

test("stray Chinese is removed from a Ukrainian answer, and Russian-only letters are fixed", () => {
  expect(cleanLanguage("усі числа吞吐 — це розрахунок")).toBe("усі числа — це розрахунок")
  expect(cleanLanguage("виміряти吞吐, а потім рішення")).toBe("виміряти, а потім рішення")
  expect(cleanLanguage("це ёмкість і ыхній")).toBe("це емкість і их ній".replace("их ній", "ихній"))
})

test("a user who writes Chinese keeps it, and clean text is untouched", () => {
  const zh = "吞吐量是每秒处理的请求数，延迟是单个请求的耗时"
  expect(cleanLanguage(zh)).toBe(zh)
  expect(cleanLanguage("active-active, failover, p95 < 6 с")).toBe("active-active, failover, p95 < 6 с")
})

test("и is turned back into і only where the dictionary says the word is wrong", async () => {
  const known = new Set(["українською", "архітектура", "і", "затримка", "рівень", "ми", "кластер", "для", "обʼєкт"])
  const ok = (w: string) => known.has(w.toLowerCase())
  const { fixI } = await import("../tool/_shared/language")
  expect(fixI("украинською и архитектура", ok)).toBe("українською і архітектура")
  expect(fixI("Рівень и ми", ok)).toBe("Рівень і ми")
  // unknown words stay, code and links are never touched
  expect(fixI("Qdrant и `украинською` https://x.io/украинською", ok)).toBe("Qdrant і `украинською` https://x.io/украинською")
  expect(fixI("задержка", ok)).toBe("задержка")
})

test("the real Ukrainian dictionary fixes the helper's text end to end", async () => {
  const proc = Bun.spawn([Bun.which("bun") ?? process.execPath, path.join(import.meta.dir, "..", "tool", "_shared", "language-worker.ts")], { stdin: "pipe", stdout: "pipe", stderr: "ignore" })
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader()
  let seen = ""
  const line = async () => {
    while (!seen.includes("\n")) seen += new TextDecoder().decode((await reader.read()).value)
    const [first, ...rest] = seen.split("\n")
    seen = rest.join("\n")
    return JSON.parse(first!)
  }
  expect((await line()).ready).toBe(true)
  ;(proc.stdin as { write(d: string): number; flush(): void }).write(JSON.stringify({ id: 1, text: "Архитектура и затримка: пропускна здатність吞吐, украинською" }) + "\n")
  ;(proc.stdin as { flush(): void }).flush()
  const answer = await line()
  proc.kill()
  expect(answer.text).toBe("Архітектура і затримка: пропускна здатність, українською")
}, 30000)

test("the plugin fixes the text of an answer through the helper process", async () => {
  const { LanguageGuard } = await import("../plugin/language-guard")
  const hooks = await LanguageGuard({} as never)
  const output = { text: "Архитектура и затримка: украинською, пропускна здатність吞吐" }
  await hooks["experimental.text.complete"]!({ sessionID: "s", messageID: "m", partID: "p" }, output)
  expect(output.text).toBe("Архітектура і затримка: українською, пропускна здатність")
}, 30000)

test("Ukrainian IT slang that the dictionary only knows in another sense is not rewritten", async () => {
  const { fixI } = await import("../tool/_shared/language")
  const ok = (w: string) => w === "репліки" // the dictionary knows only the "remarks" word
  expect(fixI("три реплики поду", ok)).toBe("три реплики поду")
})

test("what an agent writes into the record is cleaned too, and a shell command never is", async () => {
  const { LanguageGuard } = await import("../plugin/language-guard")
  const guard = await LanguageGuard({} as never)
  const note = { args: { action: "note", text: "Арифметика була正确на, ціна 5 $" } }
  await guard["tool.execute.before"]!({ tool: "brain", sessionID: "s", callID: "c" } as never, note as never)
  expect(note.args.text).not.toMatch(/[一-鿿]/)
  expect(note.args.action).toBe("note")
  const shell = { args: { command: "echo 正确" } }
  await guard["tool.execute.before"]!({ tool: "bash", sessionID: "s", callID: "c" } as never, shell as never)
  expect(shell.args.command).toBe("echo 正确")
})
