import type { Plugin } from "@nami/plugin"
import path from "node:path"
import { knownDir, nextCwd, readCwds, writeCwd } from "../tool/_shared/cwd"

// `cd` sticks across shell commands: the next command starts where the last one left off, and the TUI shows that folder.
export const CwdTracker: Plugin = async (ctx) => {
  const start = ctx.directory
  return {
    "tool.execute.before": async (input, output) => {
      if (input.tool !== "bash") return
      const here = knownDir(readCwds()[input.sessionID]) ?? start
      const args = (output.args ?? {}) as { command?: string; workdir?: string }
      // an explicit workdir is a choice made for this command: respect it, and track from there
      const base = args.workdir ? path.resolve(start, args.workdir) : here
      if (!args.workdir && here !== start) args.workdir = here
      const after = nextCwd(String(args.command ?? ""), base)
      try {
        writeCwd(input.sessionID, after === start ? undefined : after)
      } catch {}
    },
  }
}
