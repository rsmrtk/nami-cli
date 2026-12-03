import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

const stateDir = () => process.env.NAMI_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "nami")

// Which sessions are on shift, and whether the guard is alive. What a shift may do is not data and not a prompt: it is the guard plugin
// in brain/plugin/auto-guard.ts, which this file only switches on by listing the session in a state file. No live guard, no shift.
// domain: which discipline the phase belongs to (sre, finops, mlops, devops, infra). route: the phase decides which domains the rest of the
// cycle visits (it ends with `ROUTE: sre, finops`). always: runs whatever the route said.
// ---- the state the guard reads ---------------------------------------------------------------------------------------------------------------
type AutoState = { sessions: Record<string, { since: string; phase?: string; repair?: { until: string; namespaces: string[] } }> }
const autoFile = () => path.join(stateDir(), "auto.json")
function readState(): AutoState {
  try {
    return JSON.parse(readFileSync(autoFile(), "utf8"))
  } catch {
    return { sessions: {} }
  }
}
function writeState(state: AutoState) {
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
  const tmp = autoFile() + `.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 })
  renameSync(tmp, autoFile())
}
export const putOnPatrol = (sessionID: string, phase?: string, repair?: { until: string; namespaces: string[] }) => {
  const state = readState()
  state.sessions[sessionID] = { since: state.sessions[sessionID]?.since ?? new Date().toISOString(), phase, ...(repair ? { repair } : {}) }
  writeState(state)
}
export const takeOffPatrol = (sessionID: string) => {
  const state = readState()
  delete state.sessions[sessionID]
  writeState(state)
}
export const onPatrol = (sessionID: string) => sessionID in readState().sessions

/** The guard plugin writes a heartbeat when it loads. No live heartbeat means no guard, and a patrol without the guard must not run. */
export function guardAlive(): boolean {
  try {
    const { pid } = JSON.parse(readFileSync(path.join(stateDir(), "guard.json"), "utf8")) as { pid: number }
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
