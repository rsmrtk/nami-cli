import { createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { TextAttributes } from "@opentui/core"
import { useDialog } from "../ui/dialog"
import { EscButton } from "../ui/esc-button"
import { useTheme } from "../context/theme"
import { useAutopilot } from "../context/autopilot"
import { guardEvents } from "../util/brain-db"

// What the "watching your change" button opens: the whole story of the session as stages, each in its own frame. The task and its steps come
// first; the watch after it; and when something breaks again later, a new frame is added below: "Repair round 2", with its own steps. So you
// see how many times it repaired and what it did each time. Read-only; it follows the work while it runs.
const ICON = { done: "✓", running: "●", failed: "✗" } as const
const clock = (ms: number) => (ms ? new Date(ms).toTimeString().slice(0, 5) : "")
const MAX_STEPS = 14

export function DialogWatch() {
  const autopilot = useAutopilot()
  const dialog = useDialog()
  const { theme } = useTheme()
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  onMount(() => dialog.setSize("large"))
  const watch = createMemo(() => autopilot.watch)
  const left = () => Math.max(0, (watch()?.until ?? 0) - now())
  const guardLog = createMemo(() => (watch() ? guardEvents(watch()!.session, 30).filter((e) => e.kind === "repair").reverse() : []))

  return (
    <box paddingLeft={2} paddingRight={2} paddingBottom={1} gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          After your task
        </text>
        <EscButton />
      </box>
      <Show when={watch()} fallback={<text fg={theme.textMuted}>The watch is over: nothing new appeared after the change, or it was repaired.</text>}>
        {(w) => (
          <scrollbox scrollbarOptions={{ visible: false }} maxHeight={Math.max(8, Math.floor((process.stdout.rows ?? 40) * 0.7))}>
            <box gap={1}>
              <For each={w().stages}>
                {(stage) => (
                  <box border borderStyle="rounded" borderColor={stage.kind === "repair" ? theme.warning : theme.border} title={` ${stage.title} · ${clock(stage.at)} · ${stage.running ? "working" : "done"} · ${stage.steps.length} steps `} paddingLeft={1} paddingRight={1}>
                    <Show when={stage.steps.length > MAX_STEPS}>
                      <text fg={theme.textMuted}>… {stage.steps.length - MAX_STEPS} earlier steps</text>
                    </Show>
                    <For each={stage.steps.slice(-MAX_STEPS)}>
                      {(step) => (
                        <text wrapMode="none" fg={step.status === "failed" ? theme.error : step.status === "running" ? theme.warning : theme.text}>
                          {ICON[step.status]} {step.n}. {step.tool} <span style={{ fg: theme.textMuted }}>{step.what}</span>
                        </text>
                      )}
                    </For>
                    <Show when={!stage.steps.length}>
                      <text fg={theme.textMuted}>no tool called yet</text>
                    </Show>
                  </box>
                )}
              </For>
              <box border borderStyle="rounded" borderColor={theme.success} title={` Watching ${w().namespaces.join(", ")} · ${w().repairing ? "repairing now" : `${Math.floor(left() / 60_000)}:${String(Math.floor((left() % 60_000) / 1000)).padStart(2, "0")} left`} · repaired ${w().repairs}× of 5 `} paddingLeft={1} paddingRight={1}>
                <For each={w().events.slice(-8)}>{(event) => <text fg={theme.textMuted}>{event}</text>}</For>
                <Show when={guardLog().length}>
                  <text fg={theme.text}>Repairs the guard allowed:</text>
                  <For each={guardLog()}>{(r) => <text wrapMode="none" fg={theme.textMuted}>  {r.label}  {r.detail}</text>}</For>
                </Show>
                <Show when={!w().events.length && !guardLog().length}>
                  <text fg={theme.textMuted}>Quiet: looking, spending nothing.</text>
                </Show>
              </box>
            </box>
          </scrollbox>
        )}
      </Show>
    </box>
  )
}
