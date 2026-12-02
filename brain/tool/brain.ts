import { tool } from "@nami/plugin"
import { Brain } from "./_shared/store/brain"
import { embedConfig, httpEmbedder } from "./_shared/store/embed"
import { openStore } from "./_shared/store/incidents"

// The agents' direct line to nami's memory: the same SQLite file the screens (/brain) read, in-process, no server in between.
// One tool with an action instead of ten tools, because every tool schema is sent with every request.
//
// What the model may NOT do here: confirm. A lesson or a cause becomes gold (a source answers may rest on) only when a
// person says so; the tool refuses to promote unless the user's confirmation is passed explicitly.

const ACTIONS = ["recall", "show", "last", "overview", "open", "note", "lesson", "todo", "todo_done", "set_cause", "status", "confirm", "postmortem"] as const

const iid = (n: number) => `INC-${String(n).padStart(4, "0")}`
const ref = (s: string | undefined) => (s ?? "").replace(/^inc-?/i, "")

export default tool({
  description: `nami's memory of this team's incidents, lessons and follow-ups. Use it at the START of an investigation (action=recall: has this been seen before?) and at the END (note what you found, set_cause, lesson). Results are labelled gold (a person confirmed it: rest an answer on it), silver (stored but unconfirmed: say so) and incident status. Actions: recall(query), show(incident), last, overview, open(title), note(text), lesson(text), todo(text) / todo_done(id), set_cause(text), status(status), confirm (ONLY after the user said so), postmortem(incident). Without an incident given, note/todo/set_cause/status act on the current incident.`,
  args: {
    action: tool.schema.enum(ACTIONS).describe("What to do."),
    text: tool.schema.string().describe("Query, title, note, lesson, cause or to-do text, depending on the action.").optional(),
    incident: tool.schema.string().describe("Incident number such as 7 or INC-0007. Defaults to the current one.").optional(),
    status: tool.schema.enum(["open", "mitigated", "resolved"]).optional(),
    severity: tool.schema.enum(["sev1", "sev2", "sev3", "sev4"]).optional(),
    scope: tool.schema.string().describe("For recall: where you are working, as cluster or cluster/namespace. Hits from elsewhere are flagged.").optional(),
    user_confirmed: tool.schema.boolean().describe("Set true ONLY if the user has just told you to confirm this. Required for confirm.").optional(),
  },
  async execute(args) {
    const store = openStore()
    const brain = new Brain(store)
    const out = (output: string) => ({ title: `brain ${args.action}`, output })
    try {
      const current = () => (args.incident ? store.get(ref(args.incident)) : store.active())
      const need = () => {
        const i = current()
        if (!i) throw new Error(args.incident ? `no incident ${args.incident}` : "no incident is being worked on: use action=open first")
        return i
      }
      switch (args.action) {
        case "recall": {
          if (!args.text) throw new Error("recall needs text: the symptom, service or keywords")
          const cfg = embedConfig()
          const r = await brain.recall(args.text, cfg ? httpEmbedder(cfg) : undefined, { limit: 6, context: args.scope?.split("/")[0], namespace: args.scope?.split("/")[1] })
          if (!r.hits.length) return out(`Nothing like "${args.text}" in the memory (${r.mode}${r.why ? `: ${r.why}` : ""}). Treat it as new, and note what you find.`)
          const rows = r.hits.map((h) => `[${h.tier.toUpperCase()}] ${h.ref}${h.status ? ` (${h.status})` : ""}${h.note ? ` [${h.note}]` : ""}  ${h.title}\n    ${h.text.slice(0, 380)}`)
          return out(`${r.hits.length} match(es), ${r.mode === "hybrid" ? "by words and meaning" : `by words only (${r.why})`}. GOLD is confirmed; SILVER is not, say so when you rely on it.\n\n${rows.join("\n")}`)
        }
        case "overview": {
          const o = brain.overview()
          return out(`${o.incidents} incidents (${o.open} open, ${o.confirmed} confirmed), ${o.todosOpen} open to-dos; knowledge: ${o.gold} gold, ${o.silver} silver, ${o.bronze} waiting to be distilled. Current incident: ${store.active() ? iid(store.active()!.num) + " " + store.active()!.title : "none"}.`)
        }
        case "last": {
          const l = brain.last()
          return out(l ? `${l.when}  ${l.what}` : "The memory is empty.")
        }
        case "show": {
          const i = need()
          const ev = store.timeline(i.id).slice(-12).map((e) => `${e.ts.slice(11, 19)} ${e.kind}${e.target ? " " + e.target : ""}: ${e.text}`)
          const td = store.todos(i.id).map((t) => `${t.done ? "[x]" : "[ ]"} ${t.text} (${t.id.slice(0, 8)})`)
          return out(`${iid(i.num)} ${i.title}\n${i.status} ${i.severity}${i.confirmed ? " CONFIRMED" : ""}  ${i.context || "-"}\ncause: ${i.root_cause || "not recorded"}\nsummary: ${i.summary || "not recorded"}\n\nto-do:\n${td.join("\n") || "none"}\n\nlast events:\n${ev.join("\n")}`)
        }
        case "open": {
          if (!args.text) throw new Error("open needs text: a short title")
          const i = store.open({ title: args.text, severity: args.severity, actor: "agent" })
          store.setActive(i.id)
          const seen = await brain.recall(args.text, undefined, { limit: 3, exclude: i.id })
          return out(`${iid(i.num)} opened and current.${seen.hits.length ? `\nSeen before: ${seen.hits.map((h) => `[${h.tier}] ${h.ref} ${h.title}`).join("; ")}` : ""}`)
        }
        case "note": {
          const i = need()
          if (!args.text) throw new Error("note needs text")
          store.event(i.id, { kind: "note", text: args.text, actor: "agent" })
          return out(`noted on ${iid(i.num)}`)
        }
        case "lesson": {
          if (!args.text) throw new Error("lesson needs text")
          const r = brain.learn(args.text, { ref: current()?.id })
          return out(`stored as SILVER (unconfirmed): ${r.added} piece(s) added, ${r.duplicates} already known. A person must confirm it before it is trusted.`)
        }
        case "todo": {
          const i = need()
          if (!args.text) throw new Error("todo needs text")
          store.addTodo(i.id, args.text)
          return out(`to-do added to ${iid(i.num)}`)
        }
        case "todo_done": {
          const i = need()
          const t = store.todos(i.id).find((x) => x.id.startsWith(args.text ?? "~"))
          if (!t) throw new Error("no such to-do: pass the first characters of its id as text")
          store.toggleTodo(t.id)
          return out(`${t.done ? "reopened" : "done"}: ${t.text}`)
        }
        case "set_cause": {
          const i = need()
          if (!args.text) throw new Error("set_cause needs text")
          store.update(i.id, { root_cause: args.text }, "agent")
          return out(`cause recorded on ${iid(i.num)} as UNCONFIRMED. Ask the user to confirm it.`)
        }
        case "status": {
          const i = need()
          if (!args.status) throw new Error("status needs status")
          store.setStatus(i.id, args.status, "agent")
          if (args.status === "resolved") store.setActive(undefined)
          return out(`${iid(i.num)} is now ${args.status}`)
        }
        case "confirm": {
          if (!args.user_confirmed) return out("Not confirmed: only a person promotes to gold. Ask the user to confirm the cause, and call again with user_confirmed=true only after they say so.")
          const i = need()
          brain.confirmIncident(i.id, "user")
          return out(`${iid(i.num)} confirmed: it is now GOLD`)
        }
        case "postmortem":
          return out(store.postmortem(need().id))
      }
    } catch (error) {
      return out(`refused: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      store.close()
    }
  },
})
