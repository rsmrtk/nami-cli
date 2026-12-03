import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// The folder a session has moved to with `cd` (written by brain/plugin/cwd-tracker.ts). Read only: if there is none, or it is gone, the
// session's own folder is shown, as before.
export function trackedCwd(sessionID: string | undefined): string | undefined {
  if (!sessionID) return undefined
  try {
    const dir = (JSON.parse(readFileSync(path.join(process.env.NAMI_STATE_DIR ?? path.join(process.env.XDG_STATE_HOME ?? path.join(homedir(), ".local", "state"), "nami"), "cwd.json"), "utf8")) as Record<string, string>)[sessionID]
    return dir && existsSync(dir) ? dir : undefined
  } catch {
    return undefined
  }
}
