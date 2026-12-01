import { appendFile, chmod, mkdir } from "node:fs/promises"
import path from "node:path"

// Append-only record of what the agent ran and what policy decided, one JSON
// object per line. Owner-readable only: commands can contain hostnames and ids.
export type AuditEntry = { tool: string; command?: string; verdict: "allow" | "deny"; rule?: string; reason?: string }

export async function audit(entry: AuditEntry, root: string): Promise<void> {
  const file = path.join(root, ".naki", "audit.jsonl")
  await mkdir(path.dirname(file), { recursive: true })
  await appendFile(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n", { mode: 0o600 })
  await chmod(file, 0o600).catch(() => {})
}
