import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// Every shell command runs in a fresh process, so a `cd` dies with it and the next command starts in the project folder again. A person
// at a terminal expects `cd` to stick. This keeps the folder the session has moved to (written to a state file the TUI reads for the
// path under the input and in the sidebar) and starts the next command there. It is bookkeeping only: it does not widen what a command may
// do, and policy and the patrol guard still see the command as written.
const stateDir = () => process.env.NAMI_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "nami")
const file = () => path.join(stateDir(), "cwd.json")

export function readCwds(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(file(), "utf8")) as Record<string, string>
  } catch {
    return {}
  }
}

export function writeCwd(sessionID: string, dir: string | undefined) {
  const all = readCwds()
  if (dir === undefined) delete all[sessionID]
  else all[sessionID] = dir
  const keys = Object.keys(all)
  for (const old of keys.slice(0, Math.max(0, keys.length - 200))) delete all[old] // sessions end without notice: keep the newest 200
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 })
  const tmp = file() + `.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 })
  renameSync(tmp, file())
}

const isDir = (p: string) => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

/** Splits on && and ; outside quotes. A pipe or `||` ends the walk: after them a `cd` runs in a subshell or only sometimes. */
function steps(command: string): string[] | undefined {
  const out: string[] = []
  let cur = ""
  let quote = ""
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) {
      cur += c
      if (c === quote) quote = ""
    } else if (c === '"' || c === "'") {
      quote = c
      cur += c
    } else if (c === ";" || (c === "&" && command[i + 1] === "&")) {
      if (c === "&") i++
      out.push(cur)
      cur = ""
    } else if (c === "|" || c === "`" || (c === "$" && command[i + 1] === "(")) return out.concat(cur) && undefined
    else cur += c
  }
  return out.concat(cur)
}

/**
 * Where the shell will be after this command, as far as can be known without running it: each leading `cd <dir>` moves, in order, and
 * only to a folder that exists. `cd` alone and `cd ~` go home, `cd -` is unknown and changes nothing. Anything else (variables, globs,
 * pipes, subshells) is left alone: a wrong guess here would show a path the shell is not in, which is worse than showing the old one.
 */
export function nextCwd(command: string, from: string, exists: (p: string) => boolean = isDir, home = homedir()): string {
  const parts = steps(command)
  if (!parts) return from
  let cwd = from
  for (const part of parts) {
    const m = /^\s*cd(?:\s+(?:--\s+)?(.*?))?\s*$/.exec(part)
    if (!m) continue
    const raw = (m[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2")
    if (/[$*?`(){}<>|&!]/.test(raw) || raw === "-") return cwd
    const target = raw === "" || raw === "~" ? home : raw.startsWith("~/") ? path.join(home, raw.slice(2)) : path.resolve(cwd, raw)
    if (!exists(target)) return cwd // the real `cd` failed, and with && the rest did not run
    cwd = target
  }
  return cwd
}

export const knownDir = (p: string | undefined) => (p && existsSync(p) && isDir(p) ? p : undefined)
