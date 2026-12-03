import { createMemo, onMount } from "solid-js"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { DialogAlert } from "../ui/dialog-alert"
import { incidentFull, incidentId, incidents, openTodos, silverLessons } from "../util/brain-db"
import { DialogBrain } from "./dialog-brain"

// The Brain block of the sidebar, opened. Pick an incident to read it: where it is, what it says, how it is described, its timeline and to-dos.
// Everything is read-only here. No search: the list is short and meant to be read; the full searchable list is the last row.
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, max - 1) + "…" : text)
const WHEN = (iso: string) => iso.slice(5, 16).replace("T", " ")

export function DialogBrainNav() {
  const dialog = useDialog()
  onMount(() => dialog.setSize("large"))
  const todos = openTodos()
  const lessons = silverLessons()
  const options = createMemo(() => [
    ...incidents(12).map((i) => ({ value: `i:${i.num}`, title: `${incidentId(i.num)}  ${i.title}`, description: `${i.severity} · ${i.status}${i.confirmed ? " · confirmed" : ""}`, category: "Incidents" })),
    ...(todos.length ? [{ value: "todos", title: `To-do (${todos.length} open)`, description: clip(todos[0]!.text, 70), category: "Open items" }] : []),
    ...(lessons.length ? [{ value: "lessons", title: `Lessons awaiting your confirmation (${lessons.length})`, description: clip(lessons[0]!.title, 70), category: "Open items" }] : []),
    { value: "all", title: "Sessions and search", description: "the full list", category: "More" },
  ])
  return (
    <DialogSelect
      title="Brain"
      renderFilter={false}
      options={options()}
      onSelect={(option) => {
        const v = String(option.value)
        if (v.startsWith("i:")) return dialog.replace(() => <DialogIncident num={Number(v.slice(2))} />)
        if (v === "todos") return dialog.replace(() => <DialogAlert title="Open to-dos" message={todos.map((t) => `${incidentId(t.num)}  ${t.text}`).join("\n\n")} onConfirm={() => dialog.replace(() => <DialogBrainNav />)} />)
        if (v === "lessons") return dialog.replace(() => <DialogAlert title="Lessons awaiting confirmation" message={lessons.map((l) => `${l.title}\n${clip(l.body, 400)}`).join("\n\n")} onConfirm={() => dialog.replace(() => <DialogBrainNav />)} />)
        dialog.replace(() => <DialogBrain />)
      }}
    />
  )
}

function DialogIncident(props: { num: number }) {
  const dialog = useDialog()
  onMount(() => dialog.setSize("large"))
  const inc = incidentFull(props.num)
  const back = () => dialog.replace(() => <DialogBrainNav />)
  const options = createMemo(() => {
    if (!inc) return [{ value: "gone", title: "This incident is no longer in the memory", description: "", category: "Incident" }]
    const open = (title: string, text: string) => () => dialog.replace(() => <DialogAlert title={title} message={text || "(not recorded)"} onConfirm={() => dialog.replace(() => <DialogIncident num={props.num} />)} />)
    const rows: { value: string; title: string; description: string; category: string; run?: () => void }[] = [
      { value: "where", title: "Where", description: [inc.context || "no cluster recorded", inc.namespace].filter(Boolean).join(" / "), category: "Incident" },
      { value: "state", title: `${inc.severity} · ${inc.status}${inc.confirmed ? " · cause confirmed" : " · cause not confirmed"}`, description: `opened ${WHEN(inc.opened_at)} by ${inc.opened_by || "?"}${inc.closed_at ? `, closed ${WHEN(inc.closed_at)}` : ""}`, category: "Incident" },
      { value: "cause", title: "Cause", description: clip(inc.root_cause || "not recorded", 90), category: "Incident", run: open("Cause", inc.root_cause) },
      { value: "summary", title: "Summary", description: clip(inc.summary || "not recorded", 90), category: "Incident", run: open("Summary", inc.summary) },
      ...inc.todos.map((t, n) => ({ value: `t${n}`, title: `${t.done ? "☑" : "☐"} ${clip(t.text, 80)}`, description: "", category: `To-do (${inc.todos.length})`, run: open("To-do", t.text) })),
      ...inc.events.slice(-25).map((e, n) => ({ value: `e${n}`, title: `${WHEN(e.ts)}  ${e.kind}`, description: clip([e.target, e.text].filter(Boolean).join(": "), 90), category: `Timeline (${inc.events.length})`, run: open(`${e.kind} · ${WHEN(e.ts)}`, [e.actor && `by ${e.actor}`, e.target, e.text].filter(Boolean).join("\n\n")) })),
      { value: "back", title: "← All of the Brain", description: "", category: "Back" },
    ]
    return rows
  })
  return (
    <DialogSelect
      title={inc ? `${incidentId(inc.num)}  ${clip(inc.title, 60)}` : "Incident"}
      renderFilter={false}
      options={options()}
      onSelect={(option) => {
        const row = options().find((o) => o.value === option.value) as { run?: () => void } | undefined
        if (option.value === "back") return back()
        row?.run?.()
      }}
    />
  )
}
