import { getComponentCatalogue } from "@opentui/solid/components"
import { registerSpinner } from "opentui-spinner/solid"

export function registerNamiSpinner() {
  if (!getComponentCatalogue().spinner) registerSpinner()
}
