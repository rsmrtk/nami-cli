import type { Plugin } from "@nami/plugin"
import { redactSecrets } from "../tool/_shared/store/embed"

// Everything a tool prints is redacted BEFORE it reaches the model: `kubectl describe`, `env` and logs carry secrets, and
// once they are in the context they are in the provider's request and in the session history. Redacting only when we write
// to memory is too late. Secrets only: IPs and names stay, diagnosis needs them.
export const OutputGuard: Plugin = async () => ({
  "tool.execute.after": async (_input, output) => {
    if (typeof output.output === "string") output.output = redactSecrets(output.output)
  },
})
