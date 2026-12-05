// The files that make the guards mean something. If an agent could write them, a hostile line in a log or a page could make it loosen its own policy, empty the audit trail, take
// itself off patrol or switch a guard off, and every other guard would be decoration. Reading them is fine; writing, moving or deleting them is for a person, in an editor.
//
// `intent.yaml` has its own guard (it is never switchable). The rest can be released with NAMI_GUARD_EDIT=1, for the one case where nami is used to work on nami itself.
export const PROTECTED: { label: string; re: RegExp }[] = [
  { label: "the project policy", re: /\.naki[\\/]policy\.ya?ml\b/i },
  { label: "the audit trail", re: /\.naki[\\/]audit\.jsonl\b/i },
  { label: "the guard settings (protected contexts)", re: /\.naki[\\/]config\.json\b/i },
  { label: "a baseline policy", re: /(^|[\\/\s'"=>])policy\.[\w-]+\.ya?ml\b/i },
  { label: "the patrol settings", re: /(^|[\\/\s'"=>])shift\.ya?ml\b/i },
  { label: "the patrol state (which sessions are on patrol)", re: /\.local[\\/]state[\\/]nami[\\/]/i },
  { label: "the guards' code", re: /[\\/]brain[\\/](plugin|tool[\\/]_shared)[\\/]/i },
  { label: "the guards, tools and agents nami loads", re: /\.config[\\/]nami[\\/](plugin|tool|agent)[\\/]/i },
]
// A person's decision is not switchable by NAMI_GUARD_EDIT: a change plan's approval, and the command that gives it.
const PERSON_ONLY: { label: string; re: RegExp; even_reading?: boolean }[] = [
  { label: "a change plan (approval is a person's decision)", re: /\.naki[\/]plans[\/]/i },
  { label: "approving or rejecting a change plan (a person's decision)", re: /\bplan\.ts\s+(approve|reject)\b/i, even_reading: true },
]
const FILE_TOOLS = new Set(["write", "edit", "multiedit", "apply_patch", "patch"])
const READ_VERB = /^\s*(cat|less|more|head|tail|grep|egrep|fgrep|rg|ls|stat|wc|diff|bat|file|sha\d*sum|shasum|md5|jq|yq|sort|uniq|cut|awk|nl|column|realpath|readlink|test|\[)\b/

/** Which protected file a tool call would write, move or delete; undefined when it touches none or only reads. */
export function writesProtected(tool: string, args: Record<string, unknown>, env = process.env): string | undefined {
  const text = ["filePath", "path", "patch", "command", "content"].flatMap((k) => (typeof args[k] === "string" ? [args[k] as string] : [])).join("\n")
  const released = env.NAMI_GUARD_EDIT === "1"
  const hit = (s: string) => [...PERSON_ONLY, ...(released ? [] : PROTECTED)].find((p) => p.re.test(s))
  if (FILE_TOOLS.has(tool)) return hit(["filePath", "path", "patch"].flatMap((k) => (typeof args[k] === "string" ? [args[k] as string] : [])).join("\n"))?.label
  if (tool !== "bash") return
  for (const segment of text.split(/\s*(?:&&|;|\|\|?|\n)\s*/)) {
    const target = hit(segment)
    if (!target) continue
    if ((target as { even_reading?: boolean }).even_reading) return target.label
    // a segment that names the file is a read only when it starts with a reading verb AND does not redirect output into it (`cat x >> policy.yaml` is a write)
    const redirected = />{1,2}\s*['"]?[^\s'"]*/.test(segment) && [...PERSON_ONLY, ...PROTECTED].some((p) => new RegExp(`>{1,2}\\s*['"]?\\S*${p.re.source}`, p.re.flags).test(segment))
    if (!READ_VERB.test(segment) || redirected) return target.label
  }
}
