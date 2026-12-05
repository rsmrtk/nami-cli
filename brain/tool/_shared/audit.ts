import { createHash } from "node:crypto"
import { appendFile, chmod, mkdir, open, stat } from "node:fs/promises"
import { readFileSync } from "node:fs"
import path from "node:path"
import { redactSecrets } from "./store/embed"

// Append-only record of what the agent ran and what policy decided, one JSON
// object per line. Owner-readable only: commands can contain hostnames and ids, and sometimes a password typed on the command
// line, so secrets are removed before the line is written.
//
// Each line carries `prev` (the hash of the line before it) and `hash` (of its own content and `prev`), so a line that is edited, removed or inserted breaks every hash after it and
// `verifyAudit` says where. `policy` is a short hash of the project policy in force when the decision was made. This detects tampering; it does not prevent it (the file is still
// a file; self-guard stops an agent writing it) and the head hash is not anchored anywhere outside the machine: see SAFETY.md.
export type AuditEntry = { tool: string; command?: string; verdict: "allow" | "deny"; rule?: string; reason?: string; policy?: string }

const sha = (text: string) => createHash("sha256").update(text).digest("hex")
export const policyVersion = (text: string | undefined) => (text === undefined ? "none" : sha(text).slice(0, 12))

/** The hash of the last line of the file, read from its tail so a long trail costs nothing. */
async function lastHash(file: string): Promise<string> {
  try {
    const size = (await stat(file)).size
    if (!size) return "genesis"
    const handle = await open(file, "r")
    try {
      const length = Math.min(size, 8192)
      const buffer = Buffer.alloc(length)
      await handle.read(buffer, 0, length, size - length)
      const lines = buffer.toString("utf8").trimEnd().split("\n")
      const last = JSON.parse(lines[lines.length - 1]!) as { hash?: string }
      return last.hash ?? "genesis"
    } finally {
      await handle.close()
    }
  } catch {
    return "genesis"
  }
}

export async function audit(entry: AuditEntry, root: string): Promise<void> {
  const file = path.join(root, ".naki", "audit.jsonl")
  await mkdir(path.dirname(file), { recursive: true })
  const body = { at: new Date().toISOString(), ...entry, command: entry.command === undefined ? undefined : redactSecrets(entry.command) }
  const prev = await lastHash(file)
  const hash = sha(prev + JSON.stringify(body))
  await appendFile(file, JSON.stringify({ ...body, prev, hash }) + "\n", { mode: 0o600 })
  await chmod(file, 0o600).catch(() => {})
}

/** Checks the chain. Lines written before the chain existed (no `hash`) are accepted at the start; once a line has a hash, every later line must chain to it. */
export function verifyAudit(file: string): { ok: boolean; entries: number; chained: number; brokenAt?: number; why?: string } {
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean)
  let prev = "genesis"
  let chained = 0
  for (let i = 0; i < lines.length; i++) {
    let entry: Record<string, unknown>
    try {
      entry = JSON.parse(lines[i]!)
    } catch {
      return { ok: false, entries: lines.length, chained, brokenAt: i + 1, why: "a line is not JSON" }
    }
    if (entry.hash === undefined) {
      if (chained) return { ok: false, entries: lines.length, chained, brokenAt: i + 1, why: "a line without a hash after the chain began" }
      continue
    }
    const { prev: linkedTo, hash, ...body } = entry as { prev?: string; hash?: string } & Record<string, unknown>
    if (linkedTo !== prev) return { ok: false, entries: lines.length, chained, brokenAt: i + 1, why: "this line does not follow the one before it (a line was removed, inserted or reordered)" }
    // `body` was serialized with `command: undefined` dropped, so the same keys in the same order reproduce the hash
    if (sha(prev + JSON.stringify(body)) !== hash) return { ok: false, entries: lines.length, chained, brokenAt: i + 1, why: "the content of this line was changed" }
    prev = hash!
    chained++
  }
  return { ok: true, entries: lines.length, chained }
}
