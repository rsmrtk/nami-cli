import type { Hooks, Plugin } from "@nami/plugin"
import { Database } from "bun:sqlite"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { backfill, bump, start, touch, type OldSession } from "../tool/_shared/sessions"
import { openStore } from "../tool/_shared/store/incidents"

// nami keeps its own books: every session is numbered and saved in the memory database as it happens, and the step counter
// the sidebar shows is counted here. Writing here must never break a session, so every call is guarded.
const safe = (run: () => void) => {
  try {
    run()
  } catch {}
}

const namiDb = () => process.env.NAMI_DB ?? path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"), "nami", "nami-local.db")

function oldSessions(): OldSession[] {
  const file = namiDb()
  if (!existsSync(file)) return []
  const db = new Database(file, { readonly: true })
  try {
    return db.query("SELECT id, title, directory, time_created FROM session WHERE parent_id IS NULL ORDER BY time_created").all() as OldSession[]
  } finally {
    db.close()
  }
}

export const SessionLog: Plugin = async () => {
  safe(() => backfill(openStore().db, oldSessions()))
  return hooks
}

const hooks: Hooks = {
  event: async ({ event }) => {
    const e = event as { type: string; properties?: any }
    const info = e.properties?.info
    if (e.type === "session.created" && info?.id) safe(() => start(openStore().db, info.id, info.title ?? "", info.directory ?? ""))
    else if (e.type === "session.updated" && info?.id) safe(() => touch(openStore().db, info.id, { title: info.title ?? "" }))
  },
  "tool.execute.after": async (input) => {
    safe(() => bump(openStore().db, input.sessionID, "steps"))
  },
}