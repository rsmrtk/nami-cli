import type { Plugin } from "@nami/plugin"
import { bump } from "../tool/_shared/sessions"
import { openStore } from "../tool/_shared/store/incidents"
import { redactSecrets } from "../tool/_shared/store/embed"

// Everything a tool prints is redacted BEFORE it reaches the model: `kubectl describe`, `env` and logs carry secrets, and
// once they are in the context they are in the provider's request and in the session history. Redacting only when we write
// to memory is too late. Secrets only: IPs and names stay, diagnosis needs them.
export const OutputGuard: Plugin = async () => ({
  "tool.execute.after": async (input, output) => {
    if (typeof output.output !== "string") return
    const clean = redactSecrets(output.output)
    if (clean === output.output) return
    output.output = clean
    try {
      bump(openStore().db, input.sessionID, "redacted")
    } catch {}
  },
})
