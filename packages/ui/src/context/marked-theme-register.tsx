import { registerCustomTheme } from "@pierre/diffs"
import { NamiTheme } from "./marked-theme"

let registered = false

export function registerNamiTheme() {
  if (registered) return
  registered = true
  registerCustomTheme("Nami", () => Promise.resolve(NamiTheme))
}
