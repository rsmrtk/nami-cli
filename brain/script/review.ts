#!/usr/bin/env bun
// The confirmation queue. Nothing in the memory becomes gold (a source an answer may rest on) until a person says so, and the model is forbidden to say it: that is the point of
// the tiers. But 19 incidents and 37 lessons sat unconfirmed because nothing made it easy to go through them. This walks them one at a time: the cause the agent wrote, what it
// rests on, and one key for confirm, skip or quit. It only ever calls the same confirm/promote the `brain` tool refuses to call without your word.
//
//   bun brain/script/review.ts             go through the unconfirmed incidents, then the unconfirmed lessons
//   bun brain/script/review.ts --list      only print what is waiting
//   bun brain/script/review.ts --lessons   only the lessons
import { createInterface } from "node:readline/promises"
import { openStore, type Incident } from "../tool/_shared/store/incidents"
import { Brain } from "../tool/_shared/store/brain"

export type Pending = { incidents: Incident[]; lessons: { id: string; title: string; body: string; ts: string }[] }

/** What waits for a person: incidents with a stated cause that nobody confirmed (newest first), and unconfirmed lessons. */
export function pending(brain: Brain): Pending {
  const incidents = brain.store.list({ limit: 500 }).filter((i) => !i.confirmed && i.root_cause.trim())
  const lessons = brain.db.query("SELECT id,title,body,ts FROM knowledge WHERE tier = 'silver' ORDER BY ts DESC").all() as Pending["lessons"]
  return { incidents, lessons }
}

const age = (iso: string) => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400_000)
  return Number.isFinite(days) ? (days <= 0 ? "today" : `${days}d old`) : "?"
}
const ref = (i: Incident) => `INC-${String(i.num).padStart(4, "0")}`

if (import.meta.main) {
  const store = openStore()
  const brain = new Brain(store)
  const queue = pending(brain)
  const args = new Set(process.argv.slice(2))
  console.log(`${queue.incidents.length} incident(s) with an unconfirmed cause, ${queue.lessons.length} unconfirmed lesson(s)`)
  if (args.has("--list")) {
    for (const i of queue.incidents) console.log(`  ${ref(i)} (${age(i.opened_at)}) ${i.title}\n      cause: ${i.root_cause.slice(0, 160)}`)
    for (const l of queue.lessons) console.log(`  lesson ${l.id.slice(0, 8)} (${age(l.ts)}) ${l.title}`)
    process.exit(0)
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const ask = async (question: string) => (await rl.question(question)).trim().toLowerCase()
  let confirmed = 0
  let stop = false
  if (!args.has("--lessons"))
    for (const i of queue.incidents) {
      console.log(`\n${ref(i)}  ${i.title}\n  ${i.status} ${i.severity}  ${i.context || "-"}${i.namespace ? `/${i.namespace}` : ""}  opened ${age(i.opened_at)}\n  cause:   ${i.root_cause}\n  outcome: ${i.summary || "not recorded"}`)
      const answer = await ask("  [c]onfirm this cause  [s]kip  [q]uit > ")
      if (answer === "q") { stop = true; break }
      if (answer === "c") { brain.confirmIncident(i.id); confirmed++; console.log("  confirmed: it is gold now") }
    }
  if (!stop)
    for (const l of queue.lessons) {
      console.log(`\nlesson ${l.id.slice(0, 8)} (${age(l.ts)})\n  ${l.body.slice(0, 600)}`)
      const answer = await ask("  [p]romote to gold  [s]kip  [q]uit > ")
      if (answer === "q") break
      if (answer === "p") { brain.promote(l.id); confirmed++; console.log("  promoted") }
    }
  rl.close()
  console.log(`\n${confirmed} confirmed.`)
}
