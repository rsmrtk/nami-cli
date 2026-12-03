import { createStore } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { useSDK } from "./sdk"
import { useSync } from "./sync"
import { useLocal } from "./local"
import { useToast } from "../ui/toast"
import { guardAlive, onPatrol, putOnPatrol, takeOffPatrol } from "../util/patrol"
import { agentFor, alertMessage, blindMessage, decide, fetchAlerts, investigationPrompt, loadShift, logShift, newMemory, notifiers, parseVerdict, readShiftLog, stormMessage, summary, type Alert, type Shift } from "../util/shift"

// Mode: Agent / One man army. "One man army" is the second shift: code watches Alertmanager (no model tokens while it is quiet); a NEW alert
// gets its own fresh session with the right specialist, a budget and a deadline; the finding is posted to Slack/Telegram by code; and what
// happened is kept in a log that is summarised when you come back. It changes nothing: brain/plugin/auto-guard.ts refuses every write.
// It has nothing to do with the permission mode (auto-approve).

// Secrets are removed from anything that leaves the machine. This list mirrors brain/tool/_shared/store/embed.ts (the TUI cannot import brain).
const SECRET = [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, /\bAKIA[0-9A-Z]{16}\b/g, /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}\b/g, /\bsk-[A-Za-z0-9_-]{20,}\b/g, /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, /\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+@/gi, /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|authorization)["']?\s*[:=]\s*)(["']?)[^\s"',;]{4,}\2/gi]
const redact = (text: string) => SECRET.reduce((t, re) => t.replace(re, (m, g1) => (typeof g1 === "string" && g1 ? `${g1}[redacted]` : "[redacted]")), text)

export const { use: useAutopilot, provider: AutopilotProvider } = createSimpleContext({
  name: "Autopilot",
  init: () => {
    const sdk = useSDK()
    const sync = useSync()
    const local = useLocal()
    const toast = useToast()
    const [store, setStore] = createStore<{ mode: "agent" | "auto"; watching?: string; investigating?: string; handled: number; needYou: number; since?: string; lastTick?: string }>({ mode: "agent", handled: 0, needYou: 0 })
    let generation = 0

    async function investigate(alert: Alert, plan: Shift, id: number, sinks: ReturnType<typeof notifiers>) {
      const agent = agentFor(alert, plan)
      const created = await sdk.client.session.create({ directory: sdk.directory, agent, title: `[shift] ${alert.severity} ${alert.name}` }).catch(() => undefined)
      const sessionID = created?.data?.id
      if (!sessionID) return logShift({ kind: "alert", name: alert.name, severity: alert.severity, verdict: "needs-human", cause: "could not open a session to investigate", next: "look at the alert yourself" })
      putOnPatrol(sessionID, alert.name)
      setStore("investigating", alert.name)
      try {
        local.agent.set(agent)
        await sdk.client.session.promptAsync({ sessionID, agent, parts: [{ type: "text", text: investigationPrompt(alert, plan, redact) }] })
        const deadline = Date.now() + plan.investigationTimeoutMinutes * 60_000
        let started = false
        while (id === generation && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1500))
          const busy = (sync.data.session_status?.[sessionID]?.type ?? "idle") !== "idle"
          if (busy) started = true
          else if (started || Date.now() > deadline - plan.investigationTimeoutMinutes * 60_000 + 45_000) break
        }
        if ((sync.data.session_status?.[sessionID]?.type ?? "idle") !== "idle") await sdk.client.session.abort({ sessionID }).catch(() => undefined)
        const last = [...(sync.data.message[sessionID] ?? [])].reverse().find((m) => m.role === "assistant")
        const text = last ? (sync.data.part[last.id] ?? []).flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n") : ""
        const verdict = parseVerdict(text)
        const message = alertMessage(alert, verdict, redact)
        const sent: string[] = []
        const failed: string[] = []
        for (const sink of sinks) (((await sink.send(message)) === undefined ? sent : failed).push(sink.name))
        logShift({ kind: "alert", name: alert.name, severity: alert.severity, verdict: verdict.verdict, cause: redact(verdict.cause), next: redact(verdict.next), sent, failed, session: sessionID })
        setStore("handled", (n) => n + 1)
        if (verdict.verdict !== "explained") setStore("needYou", (n) => n + 1)
      } finally {
        takeOffPatrol(sessionID)
        setStore("investigating", undefined)
      }
    }

    async function watch(id: number) {
      const plan = loadShift()
      if (typeof plan === "string") return toast.show({ variant: "error", message: plan }), setStore("mode", "agent")
      if (!plan.alertmanagerUrl) return toast.show({ variant: "error", message: "One man army needs an alert source: set NAMI_ALERTMANAGER_URL (or alertmanager_url in shift.yaml)." }), setStore("mode", "agent")
      if (!guardAlive()) return toast.show({ variant: "error", message: "One man army needs the brain guard (plugin/auto-guard.ts), which is not loaded: nothing would stop a change. Run brain/install.sh and restart nami." }), setStore("mode", "agent")
      const sinks = notifiers()
      const memory = newMemory()
      const since = new Date().toISOString()
      setStore({ mode: "auto", watching: plan.alertmanagerUrl, since, handled: 0, needYou: 0 })
      logShift({ kind: "start" })
      toast.show({ variant: "info", message: `On shift: watching ${plan.alertmanagerUrl} every ${plan.intervalSeconds}s. Quiet costs nothing; reports go to ${sinks.length ? sinks.map((s) => s.name).join(", ") : "this log only (no Slack/Telegram configured)"}. Nothing is changed.` })
      let first = true
      while (id === generation) {
        try {
          const alerts = await fetchAlerts(plan.alertmanagerUrl)
          memory.failures = 0
          memory.blindTold = false
          setStore("lastTick", new Date().toISOString())
          // alerts already firing when the shift starts are the engineer's business: they are marked seen, not investigated.
          if (first) for (const a of alerts) memory.seen.set(a.fingerprint, Date.now())
          first = false
          const decision = decide(memory, alerts, plan, Date.now())
          if (decision.storm) {
            const text = stormMessage(decision.storm, decision.investigate.length)
            logShift({ kind: "storm" })
            for (const sink of sinks) await sink.send(redact(text))
          }
          for (const alert of decision.investigate) {
            if (id !== generation) break
            await investigate(alert, plan, id, sinks)
          }
        } catch (error) {
          memory.failures++
          if (memory.failures >= plan.blindAfterFailures && !memory.blindTold) {
            memory.blindTold = true
            logShift({ kind: "blind" })
            toast.show({ variant: "error", message: `The shift cannot read alerts: ${(error as Error).message}` })
            for (const sink of sinks) await sink.send(redact(blindMessage(memory.failures, "Alertmanager")))
          }
        }
        for (let waited = 0; waited < plan.intervalSeconds * 1000 && id === generation; waited += 1000) await new Promise((r) => setTimeout(r, 1000))
      }
    }

    function stop() {
      const since = store.since
      generation++
      setStore({ mode: "agent", watching: undefined, investigating: undefined })
      logShift({ kind: "stop" })
      if (since) toast.show({ variant: "info", message: summary(readShiftLog(since)), duration: 15000 })
    }

    return {
      get mode() {
        return store.mode
      },
      label() {
        if (store.mode !== "auto") return "Mode: Agent"
        const status = store.investigating ? `investigating ${store.investigating}` : "watching"
        return `Mode: One man army · ${status}${store.needYou ? ` · ${store.needYou} need you` : ""}`
      },
      set(mode: "agent" | "auto", _sessionID?: string) {
        if (mode === store.mode) return
        if (mode === "agent") return stop()
        void watch(++generation)
      },
    }
  },
})
