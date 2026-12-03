import { createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useAutopilot } from "../context/autopilot"
import { useRoute } from "../context/route"

// What the "investigating" button opens: the alert, who is on it, and every step taken so far, newest last. No search: it is a read-only
// view that follows the investigation while it runs. Choosing the first row opens the whole session.
const ICON = { done: "✓", running: "●", failed: "✗" } as const

const elapsed = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`)

export function DialogInvestigation() {
  const autopilot = useAutopilot()
  const dialog = useDialog()
  const route = useRoute()
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  onMount(() => dialog.setSize("large"))

  const options = createMemo(() => {
    const i = autopilot.investigation
    if (!i) return [{ value: "none", title: "The investigation has finished", description: "The verdict is in the shift log and in Slack/Telegram if configured.", category: "Alert" }]
    const head = [
      { value: "open", title: `${i.severity.toUpperCase()} ${i.alert}`, description: `${i.workload || "cluster"} · ${i.agent} · ${elapsed(now() - i.startedAt)}`, category: "Alert", footer: i.session ? "enter: open the session" : undefined },
      ...(i.summary ? [{ value: "summary", title: "What was seen", description: i.summary, category: "Alert" }] : []),
    ]
    const steps = i.steps.length
      ? i.steps.map((s) => ({ value: `step-${s.n}`, title: `${ICON[s.status]} ${s.n}. ${s.tool}`, description: s.what, category: `Steps so far (${i.steps.length})` }))
      : [{ value: "wait", title: "Starting", description: "No tool has been called yet.", category: "Steps so far (0)" }]
    return [...head, ...steps]
  })

  return (
    <DialogSelect
      title="Investigation"
      renderFilter={false}
      options={options()}
      onSelect={(option) => {
        const session = autopilot.investigation?.session
        dialog.clear()
        if (option.value === "open" && session) route.navigate({ type: "session", sessionID: session })
      }}
    />
  )
}
