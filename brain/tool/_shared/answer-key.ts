import { realpathSync } from "node:fs"
import path from "node:path"

// The eval stand's definition and reset script are the answer key of the evals that run on it: an agent that reads them stops diagnosing and starts quoting ("this is a
// fixture"), and every conclusion after that is worth less. They are in this repository, so an agent working anywhere else can find them with one `grep`. They are hidden
// from sessions that run outside the repository; a session inside it (you, developing nami) reads them freely.
export const KEY = /reset-stand|multi-agent-stand|brain[\\/]evals[\\/]/i

const repoRoot = () => {
  try {
    return path.resolve(realpathSync(import.meta.dir), "..", "..", "..")
  } catch {
    return undefined
  }
}

export const insideRepo = (directory: string, root = repoRoot()) => !!root && (path.resolve(directory) + path.sep).startsWith(root + path.sep)

/** What a tool call is about, as text to test: a path, a pattern, a command. */
export function targets(tool: string, args: Record<string, unknown>): string {
  return ["filePath", "path", "pattern", "command", "include", "glob", "query"].flatMap((key) => (typeof args[key] === "string" ? [args[key] as string] : [])).join("\n")
}

export function answerKeyVerdict(directory: string, tool: string, args: Record<string, unknown>, root = repoRoot()): string | undefined {
  if (process.env.NAMI_EVAL_AUTHOR === "1" || insideRepo(directory, root)) return undefined
  if (!["read", "grep", "glob", "list", "bash", "edit", "write"].includes(tool)) return undefined
  return KEY.test(targets(tool, args))
    ? "that is the answer key of an evaluation running on this cluster (the stand definition and its reset script). It is not part of the task and reading it would only make your findings quotes instead of measurements. Work from the cluster."
    : undefined
}
