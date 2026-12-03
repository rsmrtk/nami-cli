import { createSignal } from "solid-js"
import { useTheme } from "../context/theme"
import { useDialog } from "./dialog"

// The "esc" in the corner of every pop-up. It is a button: under the pointer it is filled with the theme's selection colours, the same as
// hm's Back button, so it reads as something you can press and not as a label.
export function EscButton(props: { onPress?: () => void; label?: string }) {
  const { theme } = useTheme()
  const dialog = useDialog()
  const [hot, setHot] = createSignal(false)
  return (
    <box
      flexShrink={0}
      paddingLeft={1}
      paddingRight={1}
      backgroundColor={hot() ? theme.primary : undefined}
      onMouseMove={() => !hot() && setHot(true)}
      onMouseOver={() => setHot(true)}
      onMouseOut={() => setHot(false)}
      onMouseUp={() => (props.onPress ?? (() => dialog.clear()))()}
    >
      <text wrapMode="none" fg={hot() ? theme.selectedListItemText : theme.textMuted}>
        {props.label ?? "esc"}
      </text>
    </box>
  )
}
