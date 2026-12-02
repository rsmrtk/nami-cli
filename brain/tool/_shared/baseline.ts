import { readFileSync, readdirSync, realpathSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { parsePolicy, type Rule } from "./policy"

// Not in plugin/: nami calls EVERY export of a plugin file as a plugin, so a helper exported from there breaks loading.
// policy.<name>.yaml next to this plugin's folder (not policy.example.yaml). The plugin directory is a symlink into the repo,
// so look at both the link and the real path.
export function baselineRules(dirs = pluginDirs()): Rule[] {
  const seen = new Set<string>()
  const rules: Rule[] = []
  for (const dir of dirs) {
    let names: string[] = []
    try {
      names = readdirSync(dir).filter((n) => /^policy\..+\.yaml$/.test(n) && n !== "policy.example.yaml").sort()
    } catch {}
    for (const n of names) {
      if (seen.has(n)) continue
      seen.add(n)
      rules.push(...parsePolicy(readFileSync(path.join(dir, n), "utf-8")))
    }
  }
  return rules
}
function pluginDirs() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const out = [path.join(here, "..", "..")]
  try {
    out.push(path.join(realpathSync(here), "..", ".."))
  } catch {}
  return out
}

