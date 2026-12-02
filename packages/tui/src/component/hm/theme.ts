// hm inside nami: the colours are nami's own theme, not a second copy. KubeK9s binds nami's theme context once; every
// read below then goes through nami's reactive proxy, so /themes recolours these pages too.
import { tint as namiTint, type Theme } from "../../theme"

export type { Theme }
export const tint = namiTint

type Source = {
  theme: Theme
  selected: string
  all: () => Record<string, unknown>
  set: (name: string) => boolean
}
let source: Source | undefined
export function bindTheme(next: Source) {
  source = next
}

export const theme: Theme = new Proxy({} as Theme, { get: (_t, key: string) => (source!.theme as any)[key] })
export const themeName = () => source!.selected
export const themeNames = () => Object.keys(source!.all()).sort()
// nami keeps the choice in its own store, so a preview is a real switch that the caller undoes with the old name.
export function setTheme(next: string, _persist = true): boolean {
  return source!.set(next)
}
export function nextTheme(): string {
  const names = themeNames()
  const next = names[(names.indexOf(themeName()) + 1) % names.length]!
  source!.set(next)
  return next
}
