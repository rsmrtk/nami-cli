import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useAutopilot } from "../context/autopilot"
import { onMount } from "solid-js"

// What the Mode button opens: the two modes, each with what it does, so nobody has to guess what a click will start.
export function DialogMode(props: { sessionID?: string }) {
  const autopilot = useAutopilot()
  const dialog = useDialog()
  onMount(() => dialog.setSize("small"))
  return (
    <DialogSelect
      title="Mode"
      renderFilter={false}
      current={autopilot.mode === "auto" ? "army" : "agent"}
      options={[
        { value: "agent", title: "Agent", description: "You drive, nami helps" },
        { value: "army", title: "One man army", description: "Second shift, changes nothing" },
      ]}
      onSelect={(option) => {
        dialog.clear()
        autopilot.set(option.value === "army" ? "auto" : "agent", props.sessionID)
      }}
    />
  )
}
