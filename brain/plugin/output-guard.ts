import type { Plugin } from "@nami/plugin"
import { bump, logGuard } from "../tool/_shared/sessions"
import { openStore } from "../tool/_shared/store/incidents"
import { redactSecrets, secretFindings } from "../tool/_shared/store/embed"

// Everything a tool prints is redacted BEFORE it reaches the model: `kubectl describe`, `env` and logs carry secrets, and
// once they are in the context they are in the provider's request and in the session history. Redacting only when we write
// to memory is too late. Secrets only: IPs and names stay, diagnosis needs them.
export const OutputGuard: Plugin = async () => ({
  "tool.execute.after": async (input, output) => {
    if (typeof output.output !== "string") return
    const clean = redactSecrets(output.output)
    if (clean === output.output) return
    const found = secretFindings(output.output)
    output.output = clean
    try {
      const db = openStore().db
      bump(db, input.sessionID, "redacted")
      // where it came from: the address for a page, the name for a skill, the (redacted) command for the shell
      const args = (input.args ?? {}) as { url?: string; name?: string; command?: string }
      const source = redactSecrets(args.url ?? args.name ?? args.command ?? "").slice(0, 160)
      logGuard(db, input.sessionID, {
        kind: "redacted",
        tool: input.tool,
        label: found.map((f) => f.kind).join(", ") || "secret",
        detail: `${source ? `${source} → ` : ""}${found.map((f) => `${f.kind} ×${f.count} ${f.sample}`).join("; ")}`,
      })
    } catch {}
  },
})
