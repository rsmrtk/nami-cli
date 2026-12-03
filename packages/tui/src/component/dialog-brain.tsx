import { createMemo } from "solid-js"
import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { useRoute } from "../context/route"
import { incidentId, incidents, sessionId, sessions } from "../util/brain-db"
import { KubeHm } from "./kube-hm-page"

// /brain: every numbered session and every incident in one searchable list. A session opens in nami; an incident opens
// on its page in the memory menu; the last row is the full menu (to-do, lessons, search, confirm, post-mortem).
export function DialogBrain() {
  const dialog = useDialog()
  const route = useRoute()
  const options = createMemo(() => [
    { title: "Open the full memory menu", value: "menu", category: "Memory", description: "to-do, lessons, search, confirm, post-mortem" },
    ...sessions(40).map((s) => ({
      title: `${sessionId(s.num)}  ${s.title || "(untitled)"}`,
      value: `s:${s.id}`,
      category: "Sessions",
      description: [s.agent, `${s.steps} steps`, s.denied ? `${s.denied} blocked` : ""].filter(Boolean).join(" · "),
    })),
    ...incidents(40).map((i) => ({
      title: `${incidentId(i.num)}  ${i.title}`,
      value: `i:${i.num}`,
      category: "Incidents",
      description: `${i.severity} · ${i.status}${i.confirmed ? " · confirmed" : ""}`,
    })),
  ])
  return (
    <DialogSelect
      title="Brain"
      options={options()}
      onSelect={(option) => {
        const v = String(option.value)
        if (v.startsWith("s:")) {
          dialog.clear()
          return route.navigate({ type: "session", sessionID: v.slice(2) })
        }
        if (v.startsWith("i:")) return dialog.replace(() => <KubeHm start={`incident ${v.slice(2)}`} />)
        dialog.replace(() => <KubeHm start="brain" />)
      }}
    />
  )
}
