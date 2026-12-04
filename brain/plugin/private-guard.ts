import type { Plugin } from "@nami/plugin"
import { externalDestinations, privateMode, providerIsLocal, WEB_TOOLS } from "../tool/_shared/private-mode"

// NAMI_PRIVATE_MODE=1: data stays inside the customer's environment. See tool/_shared/private-mode.ts for what is checked and what is not (it is a set of checks at the places data leaves, not a sandbox).
export const PrivateGuard: Plugin = async () => ({
  "chat.message": async (input) => {
    if (!privateMode() || !input.model) return
    if (!providerIsLocal(input.model.providerID))
      throw new Error(`Private mode (NAMI_PRIVATE_MODE=1): the model provider "${input.model.providerID}" is not a local one, so this message is not sent. Choose a local model (ollama, lmstudio...), or list the provider in NAMI_PRIVATE_PROVIDERS if it runs inside your environment.`)
  },
  "tool.execute.before": async (input, output) => {
    if (!privateMode()) return
    if (WEB_TOOLS.has(input.tool)) throw new Error(`Private mode (NAMI_PRIVATE_MODE=1): the web tool "${input.tool}" is refused: nothing leaves this environment.`)
    if (input.tool !== "bash") return
    const hosts = externalDestinations(String((output.args as { command?: string } | undefined)?.command ?? ""))
    if (hosts.length) throw new Error(`Private mode (NAMI_PRIVATE_MODE=1): this command reaches ${hosts.slice(0, 3).join(", ")}, which is not a local address. Use a local source, or list the host in NAMI_PRIVATE_ALLOW_HOSTS if it is inside your environment.`)
  },
})
