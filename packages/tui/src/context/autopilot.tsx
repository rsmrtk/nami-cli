import { createStore } from "solid-js/store"
import { createSimpleContext } from "./helper"
import { useSDK } from "./sdk"
import { useSync } from "./sync"
import { useLocal } from "./local"
import { useToast } from "../ui/toast"
import { useRoute } from "./route"
import { createEffect, createSignal, onCleanup, untrack } from "solid-js"
import { guardAlive, onPatrol, putOnPatrol, takeOffPatrol } from "../util/patrol"
import { MUTATING, alertTouched, workStages, investigationSteps, touchedNamespaces, repairPrompt, reportRows, routeAgent, agentFor, alertMessage, blindMessage, confirmed, decide, fetchAlerts, fetchClusterAlerts, investigationPrompt, loadShift, logShift, newMemory, notifiers, parseVerdict, readShiftLog, stormMessage, summary, type Alert, type Shift } from "../util/shift"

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
    const route = useRoute()
    const [store, setStore] = createStore<{ mode: "agent" | "auto"; watching?: string; investigating?: string; session?: string; agent?: string; severity?: string; workload?: string; summary?: string; startedAt?: number; handled: number; needYou: number; since?: string; lastTick?: string; guarding?: { until: number; namespaces: string[]; session: string; repairing: boolean; events: string[]; repairs: number }; report?: { rows: ReturnType<typeof reportRows>; text: string } }>({ mode: "agent", handled: 0, needYou: 0 })
    let generation = 0
    // The button's numbers are rebuilt from every message of the session. Doing that on every streamed token (the store changes that often) made the
    // footer the busiest thing on screen; once a second is as fresh as a person can read, so these read a beat, not the stream.
    const [beat, setBeat] = createSignal(0)
    createEffect(() => {
      if (!store.guarding && !store.investigating) return
      const timer = setInterval(() => setBeat((n) => n + 1), 1000)
      onCleanup(() => clearInterval(timer))
    })

    async function investigate(alert: Alert, plan: Shift, id: number, sinks: ReturnType<typeof notifiers>) {
      const agent = agentFor(alert, plan)
      const created = await sdk.client.session.create({ directory: sdk.directory, agent, title: `[shift] ${alert.severity} ${alert.name}` }).catch(() => undefined)
      const sessionID = created?.data?.id
      if (!sessionID) return logShift({ kind: "alert", name: alert.name, severity: alert.severity, verdict: "needs-human", cause: "could not open a session to investigate", next: "look at the alert yourself" })
      putOnPatrol(sessionID, alert.name)
      setStore({ investigating: alert.name, session: sessionID, agent, severity: alert.severity, workload: alert.labels.workload ?? alert.labels.namespace ?? "", summary: redact(alert.annotations.summary ?? ""), startedAt: Date.now() })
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
        setStore({ investigating: undefined, session: undefined, agent: undefined, severity: undefined, workload: undefined, summary: undefined, startedAt: undefined })
      }
    }

    async function watch(id: number) {
      const plan = loadShift()
      if (typeof plan === "string") return toast.show({ variant: "error", message: plan }), setStore("mode", "agent")
      if (!guardAlive()) return toast.show({ variant: "error", message: "One man army needs the brain guard (plugin/auto-guard.ts), which is not loaded: nothing would stop a change. Run brain/install.sh and restart nami." }), setStore("mode", "agent")
      const sinks = notifiers()
      const memory = newMemory()
      const since = new Date().toISOString()
      // Alertmanager when its address is set, otherwise the cluster itself: the shift works with no alerting set up at all
      const source = plan.alertSource === "alertmanager" || (plan.alertSource === "auto" && plan.alertmanagerUrl) ? "alertmanager" : "cluster"
      if (source === "alertmanager" && !plan.alertmanagerUrl) return toast.show({ variant: "error", message: "alert_source is alertmanager but no address is set: NAMI_ALERTMANAGER_URL or alertmanager_url in shift.yaml." }), setStore("mode", "agent")
      const streaks = new Map<string, number>()
      const where = source === "alertmanager" ? plan.alertmanagerUrl : "the current kube context"
      setStore({ mode: "auto", watching: where, since, handled: 0, needYou: 0 })
      logShift({ kind: "start" })
      toast.show({ variant: "info", message: `On shift: watching ${where} every ${plan.intervalSeconds}s. Quiet costs nothing; reports go to ${sinks.length ? sinks.map((s) => s.name).join(", ") : "this log only (no Slack/Telegram configured)"}. Nothing is changed.` })
      let first = true
      while (id === generation) {
        try {
          const raw = source === "alertmanager" ? await fetchAlerts(plan.alertmanagerUrl) : confirmed(streaks, await fetchClusterAlerts(), plan.confirmPolls)
          memory.failures = 0
          memory.blindTold = false
          const alerts = raw
          setStore("lastTick", new Date().toISOString())
          // by default what is already wrong when the shift starts is investigated too (that is what the second shift is for); skip_existing: true leaves it to you
          if (first && plan.skipExisting) for (const a of alerts) memory.seen.set(a.fingerprint, Date.now())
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
            toast.show({ variant: "error", message: `The shift cannot read its alert source: ${(error as Error).message}` })
            for (const sink of sinks) await sink.send(redact(blindMessage(memory.failures, source === "alertmanager" ? "Alertmanager" : "the cluster (kubectl)")))
          }
        }
        for (let waited = 0; waited < plan.intervalSeconds * 1000 && id === generation; waited += 1000) await new Promise((r) => setTimeout(r, 1000))
      }
    }

    // ---- the 7 minutes after a task -------------------------------------------------------------------------------------------------
    // When a task given in this session ends while One man army is on, the shift does not just go quiet: for seven minutes code keeps looking at the
    // namespaces the task worked in. Quiet costs nothing. A NEW problem there wakes the same specialist in the same session, which may repair
    // only what it changed (the guard, brain/plugin/auto-guard.ts, allows nothing else) and reports with the four headings.
    const GUARD_MINUTES = 7
    let guardRun = 0
    const stamp = () => new Date().toTimeString().slice(0, 8)
    const note = (text: string) => setStore("guarding", "events", (list) => [...(list ?? []), `${stamp()}  ${text}`].slice(-30))
    async function afterTask(sessionID: string, id: number) {
      const commands = (sync.data.message[sessionID] ?? []).flatMap((m) => (sync.data.part[m.id] ?? []).flatMap((p: any) => (p.type === "tool" && p.tool === "bash" && p.state?.status === "completed" && typeof p.state?.input?.command === "string" ? [p.state.input.command as string] : [])))
      // only what really ran: a change the guard refused changed nothing, and starts no watch
      const changing = commands.filter((c) => MUTATING.test(c))
      const namespaces = touchedNamespaces(commands)
      // the repair is the same specialist's work, not the default agent's: a prompt without an agent goes to Chat
      const taskAgent = [...(sync.data.message[sessionID] ?? [])].reverse().find((m: any) => m.role === "user")?.agent
      if (!namespaces.length || !guardAlive()) return // it changed nothing in a cluster, or nothing would stop a bad repair: there is nothing to watch
      // a second task in the same session starts its own watch: the first one must stop, or two loops send the same repair twice
      const run = ++guardRun
      let until = Date.now() + GUARD_MINUTES * 60_000
      setStore("guarding", { until, namespaces, session: sessionID, repairing: false, repairs: 0, events: [`${stamp()}  Task finished. Watching ${namespaces.join(", ")} for ${GUARD_MINUTES} min`] })
      putOnPatrol(sessionID, "after-task", { until: new Date(until).toISOString(), namespaces })
      const streaks = new Map<string, number>()
      const seen = new Set<string>()
      try {
        for (const a of await fetchClusterAlerts(undefined, namespaces).catch(() => [])) seen.add(a.fingerprint) // what is wrong right now is what the task left, not a regression
        while (id === generation && run === guardRun && Date.now() < until && store.guarding?.session === sessionID && (store.guarding?.repairs ?? 0) < 5) {
          await new Promise((r) => setTimeout(r, 20_000))
          if ((sync.data.session_status?.[sessionID]?.type ?? "idle") !== "idle") continue // a person is working in it: do not talk over them
          const now = confirmed(streaks, (await fetchClusterAlerts(undefined, namespaces).catch(() => [])).filter((a) => namespaces.includes(a.labels.namespace ?? "") && alertTouched(a, changing)), 2).filter((a) => !seen.has(a.fingerprint))
          if (!now.length) continue
          for (const a of now) seen.add(a.fingerprint)
          setStore("guarding", "repairing", true)
          setStore("guarding", "repairs", (n) => (n ?? 0) + 1)
          note(`New problem after the change: ${now.map((a) => `${a.name} ${a.labels.workload ?? ""}`.trim()).join("; ")}`)
          note("Asked the specialist to repair only what it changed")
          const minutes = Math.max(1, Math.round((until - Date.now()) / 60_000))
          logShift({ kind: "alert", name: now[0]!.name, severity: now[0]!.severity, verdict: "unclear", cause: `after your task: ${now.length} new problem(s) in ${namespaces.join(", ")}`, session: sessionID })
          await sdk.client.session.promptAsync({ sessionID, ...(taskAgent ? { agent: taskAgent } : {}), parts: [{ type: "text", text: repairPrompt(now, namespaces, minutes, redact) }] })
          let started = false
          for (let waited = 0; waited < 8 * 60_000 && id === generation; waited += 1500) {
            await new Promise((r) => setTimeout(r, 1500))
            const busy = (sync.data.session_status?.[sessionID]?.type ?? "idle") !== "idle"
            if (busy) started = true
            else if (started) break
          }
          setStore("guarding", "repairing", false)
          // a repair has to hold: the seven minutes start again from here, so a fix that breaks again six minutes later is seen and repaired again
          until = Date.now() + GUARD_MINUTES * 60_000
          setStore("guarding", "until", until)
          putOnPatrol(sessionID, "after-task", { until: new Date(until).toISOString(), namespaces })
          note(`Repair round ${store.guarding?.repairs ?? 1} finished. Watching again for ${GUARD_MINUTES} min`)
        }
      } finally {
        if (run === guardRun) {
          takeOffPatrol(sessionID)
          setStore("guarding", undefined)
        }
      }
    }

    // a task in the open session ended (it was working, now it is not) while the mode is on: start watching what it changed
    let wasBusy = false
    createEffect(() => {
      const sessionID = route.data.type === "session" ? route.data.sessionID : undefined
      const busy = sessionID ? (sync.data.session_status?.[sessionID]?.type ?? "idle") !== "idle" : false
      if (store.mode === "auto" && sessionID && sessionID !== store.session && wasBusy && !busy && !store.guarding?.repairing) void afterTask(sessionID, generation)
      wasBusy = busy
    })

    function stop() {
      const since = store.since
      generation++
      if (store.guarding) takeOffPatrol(store.guarding.session)
      setStore({ mode: "agent", watching: undefined, investigating: undefined, session: undefined, guarding: undefined })
      logShift({ kind: "stop" })
      if (since) {
        const entries = readShiftLog(since)
        setStore("report", { rows: reportRows(entries), text: summary(entries) })
      }
    }

    return {
      get mode() {
        return store.mode
      },
      label() {
        if (store.mode !== "auto") return "Mode: Agent"
        return `Mode: One man army${store.needYou ? ` · ${store.needYou} need you` : ""}`
      },
      /** the investigation in progress, if any, for the button and its pop-up */
      get investigation() {
        if (!store.investigating) return undefined
        beat()
        const steps = untrack(() => investigationSteps((store.session ? sync.data.message[store.session] : undefined) ?? [], (id) => sync.data.part[id] ?? [], redact))
        return { alert: store.investigating, session: store.session, agent: store.agent ?? "", severity: store.severity ?? "", workload: store.workload ?? "", summary: store.summary ?? "", startedAt: store.startedAt ?? Date.now(), steps }
      },
      /** the 7 minutes after a task, for the button and its pop-up: what the task changed, what the watch has seen, how long is left */
      get watch() {
        const g = store.guarding
        if (!g) return undefined
        beat()
        const { changes, stages } = untrack(() => ({
          changes: (sync.data.message[g.session] ?? []).flatMap((m) => (sync.data.part[m.id] ?? []).flatMap((p: any) => (p.type === "tool" && p.tool === "bash" && typeof p.state?.input?.command === "string" && MUTATING.test(p.state.input.command) ? [redact(String(p.state.input.command)).replace(/\s+/g, " ").slice(0, 110)] : []))),
          stages: workStages(sync.data.message[g.session] ?? [], (id) => sync.data.part[id] ?? [], redact),
        }))
        return { session: g.session, namespaces: g.namespaces, until: g.until, repairing: g.repairing, repairs: g.repairs, events: g.events, changes, stages }
      },
      /** a finished shift's report, once, for the pop-up */
      takeReport() {
        const r = store.report
        if (r) setStore("report", undefined)
        return r
      },
      get hasReport() {
        return !!store.report
      },
      /** a person sent a message in a session that is on its after-task watch: they are working in it now, so the watch ends and the guard lets their task change things */
      release(sessionID: string) {
        if (store.guarding?.session !== sessionID) return
        guardRun++
        takeOffPatrol(sessionID)
        setStore("guarding", undefined)
        toast.show({ variant: "info", message: "After-task watch ended: you sent a new task, it may change things" })
      },
      /** which agent a message should go to (Chat hands off by itself; in One man army every message is routed) */
      route(text: string, current: string, available: string[]) {
        return routeAgent(text, current, store.mode === "auto", available)
      },
      set(mode: "agent" | "auto", _sessionID?: string) {
        if (mode === store.mode) return
        if (mode === "agent") return stop()
        void watch(++generation)
      },
    }
  },
})
