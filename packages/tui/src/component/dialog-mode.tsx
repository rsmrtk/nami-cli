import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useAutopilot } from "../context/autopilot"

// What the Mode button opens: the two modes, each with what it does, so nobody has to guess what a click will start.
export function DialogMode(props: { sessionID?: string }) {
  const autopilot = useAutopilot()
  const dialog = useDialog()
  return (
    <DialogSelect
      title="Mode"
      current={autopilot.mode === "auto" ? "army" : "agent"}
      options={[
        { value: "agent", title: "Agent", description: "Chat. You drive; nami calls agents and skills when the work needs them." },
        { value: "army", title: "One man army", description: "Second shift while you are away. Watches Alertmanager (costs nothing while quiet); on a new alert the right specialist investigates, reports to Slack/Telegram and the journal. Reads only: changes nothing." },
      ]}
      onSelect={(option) => {
        dialog.clear()
        autopilot.set(option.value === "army" ? "auto" : "agent", props.sessionID)
      }}
    />
  )
}
