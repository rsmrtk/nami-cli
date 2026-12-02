import type { TuiPlugin, TuiPluginApi } from "@nami/plugin/tui"
import type { BuiltinTuiPlugin } from "../builtins"
import { createMemo, createSignal, onCleanup, Show } from "solid-js"
import { brainStats, incidentId, kubeContext, sessionByRef, sessionId } from "../../util/brain-db"

const id = "internal:sidebar-brain"

// What nami knows about THIS session and the memory, read from its own books every couple of seconds: the session number,
// the incident being worked on, what the guards did, the steps spent, and which cluster kubectl points at. A block with
// nothing to say is not drawn, so the column stays quiet until there is something worth reading.
function View(props: { api: TuiPluginApi; session_id: string }) {
  const theme = () => props.api.theme.current
  const [tick, setTick] = createSignal(0)
  const timer = setInterval(() => setTick((n) => n + 1), 2000)
  onCleanup(() => clearInterval(timer))
  const row = createMemo(() => (tick(), sessionByRef(props.session_id)))
  const mem = createMemo(() => (tick(), brainStats()))
  const ctx = createMemo(() => (tick(), kubeContext()))
  const budget = createMemo(() => {
    const name = row()?.agent || props.api.state.session.messages(props.session_id).findLast((m) => m.role === "user")?.agent
    const agents = (props.api.state.config as { agent?: Record<string, { steps?: number }> }).agent ?? {}
    return name ? agents[name]?.steps : undefined
  })
  const sevColor = () => (["sev1", "sev2"].includes(mem().active?.severity ?? "") ? theme().error : theme().warning)

  return (
    <box gap={1}>
      <Show when={row()}>
        <text fg={theme().textMuted}>
          <b style={{ fg: theme().text }}>{sessionId(row()!.num)}</b> saved to memory
        </text>
      </Show>
      <Show when={mem().active || mem().todos > 0 || mem().silver > 0}>
        <box>
          <text fg={theme().text}>
            <b>Brain</b>
          </text>
          <Show when={mem().active}>
            <text fg={sevColor()}>
              ● {incidentId(mem().active!.num)} · {mem().active!.severity} · {mem().active!.status}
            </text>
          </Show>
          <Show when={mem().todos > 0}>
            <text fg={theme().textMuted}>{mem().todos} to-do open</text>
          </Show>
          <Show when={mem().silver > 0}>
            <text fg={theme().textMuted}>{mem().silver} lesson(s) await your confirmation</text>
          </Show>
        </box>
      </Show>
      <Show when={(row()?.denied ?? 0) > 0 || (row()?.redacted ?? 0) > 0}>
        <box>
          <text fg={theme().text}>
            <b>Guards</b>
          </text>
          <Show when={(row()?.denied ?? 0) > 0}>
            <text fg={theme().warning}>
              {row()!.denied} blocked{row()!.last_denied ? ` (${row()!.last_denied})` : ""}
            </text>
          </Show>
          <Show when={(row()?.redacted ?? 0) > 0}>
            <text fg={theme().textMuted}>{row()!.redacted} output(s) had secrets removed</text>
          </Show>
        </box>
      </Show>
      <Show when={ctx()}>
        <box>
          <text fg={theme().text}>
            <b>Cluster</b>
          </text>
          <text fg={/prod/i.test(ctx()) ? theme().error : theme().textMuted}>{ctx()}</text>
        </box>
      </Show>
      <Show when={(row()?.steps ?? 0) > 0}>
        <text fg={theme().textMuted}>
          <b style={{ fg: theme().text }}>Steps</b> {row()!.steps}
          {budget() ? `/${budget()}` : ""}
        </text>
      </Show>
    </box>
  )
}

const tui: TuiPlugin = async (api) => {
  api.slots.register({
    order: 150,
    slots: {
      sidebar_content(_ctx, props) {
        return <View api={api} session_id={props.session_id} />
      },
    },
  })
}

const plugin: BuiltinTuiPlugin = {
  id,
  tui,
}

export default plugin
