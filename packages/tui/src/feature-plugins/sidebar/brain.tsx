import type { TuiPlugin, TuiPluginApi } from "@nami/plugin/tui"
import type { BuiltinTuiPlugin } from "../builtins"
import { DialogBrainNav } from "../../component/dialog-brain-nav"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { brainStats, contextProtection, findingStats, guardEvents, planStats, incidentId, kubeContext, sessionByRef, sessionId } from "../../util/brain-db"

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
  const [guardsOpen, setGuardsOpen] = createSignal(false)
  const caught = createMemo(() => (tick(), guardsOpen() ? guardEvents(props.session_id) : []))
  const ctx = createMemo(() => (tick(), kubeContext()))
  const found = createMemo(() => (tick(), findingStats()))
  const plans = createMemo(() => (tick(), planStats(props.api.state.path.directory)))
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
          <box flexDirection="row" gap={1} onMouseUp={() => props.api.ui.dialog.replace(() => <DialogBrainNav />)}>
            <text fg={theme().text}>
              <b>Brain</b>
            </text>
            <text fg={theme().textMuted}>▸ open</text>
          </box>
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
          <box flexDirection="row" gap={1} onMouseDown={() => setGuardsOpen((x) => !x)}>
            <text fg={theme().text}>{guardsOpen() ? "▼" : "▶"}</text>
            <text fg={theme().text}>
              <b>Guards</b>
            </text>
          </box>
          <Show when={(row()?.denied ?? 0) > 0}>
            <text fg={theme().warning}>
              {row()!.denied} blocked{row()!.last_denied ? ` (${row()!.last_denied})` : ""}
            </text>
          </Show>
          <Show when={(row()?.redacted ?? 0) > 0}>
            <text fg={theme().textMuted}>{row()!.redacted} output(s) had secrets removed</text>
          </Show>
          <Show when={guardsOpen()}>
            <Show when={caught().length === 0}>
              <text fg={theme().textMuted}>nothing recorded for this session yet</text>
            </Show>
            <For each={caught()}>
              {(event) => (
                <box>
                  <text fg={event.kind === "denied" ? theme().warning : theme().text} wrapMode="word">
                    {event.kind === "denied" ? "blocked" : event.kind === "repair" ? "repaired" : "redacted"} · {event.tool} · {event.ts.slice(11, 19)}
                  </text>
                  <text fg={theme().textMuted} wrapMode="word">
                    {event.kind === "redacted" ? event.detail || event.label : `${event.label}: ${event.detail}`}
                  </text>
                </box>
              )}
            </For>
          </Show>
        </box>
      </Show>
      <Show when={found().total > 0}>
        <box>
          <text fg={theme().text}>
            <b>Findings</b>
          </text>
          <text fg={theme().textMuted}>
            {found().total} from {found().agents} agent{found().agents === 1 ? "" : "s"} · {found().observed} observed, {found().inferred} inferred
          </text>
          <Show when={found().withoutEvidence > 0}>
            <text fg={theme().warning}>{found().withoutEvidence} with no evidence listed (the tool refuses this: someone wrote the table directly)</text>
          </Show>
        </box>
      </Show>
      <Show when={plans().pending > 0 || plans().approved > 0}>
        <box>
          <text fg={theme().text}>
            <b>Change plans</b>
          </text>
          <Show when={plans().pending > 0}>
            <text fg={theme().warning}>
              {plans().pending} waiting for you: bun brain/script/plan.ts list
            </text>
          </Show>
          <Show when={plans().approved > 0}>
            <text fg={theme().textMuted}>{plans().approved} approved and still valid</text>
          </Show>
        </box>
      </Show>
      <Show when={ctx()}>
        <box>
          <text fg={theme().text}>
            <b>Cluster</b>
          </text>
          <text fg={/prod/i.test(ctx()) ? theme().error : theme().textMuted}>{ctx()}</text>
          <Show when={contextProtection(ctx())}>
            {(state) => (
              <text fg={state() === "guarded" ? theme().textMuted : theme().error} wrapMode="word">
                {state() === "guarded" ? "bare kubectl is refused: --context required" : "no guard: a bare kubectl goes here"}
              </text>
            )}
          </Show>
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
