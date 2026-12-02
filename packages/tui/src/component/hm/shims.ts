// The services hm asks its host for, answered by nami: its dialog, toast, clipboard and theme. The data side is
// hm's own kubectl wrapper, so the pages need no server round trip.
import { InstallationVersion } from "@rsmrtk/core/installation/version"
import { useDialog as useNamiDialog } from "../../ui/dialog"
import { useToast } from "../../ui/toast"
import { useClipboard } from "../../context/clipboard"
import { useTheme as useNamiTheme } from "../../context/theme"
import { runInteractive } from "../../editor"
import { kube } from "./kube"
import { cloud } from "./cloud-data"
import { bindTheme, theme } from "./theme"

export { runInteractive, useToast, useClipboard }
export const VERSION = String(InstallationVersion)

export function useSDK() {
  return { client: { experimental: { kube, cloud } } }
}

export function useTheme() {
  const ctx = useNamiTheme()
  bindTheme(ctx as any)
  return { theme }
}

export const useDialog = useNamiDialog
