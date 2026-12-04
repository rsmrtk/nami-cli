import type { Plugin } from "@nami/plugin"

// .naki/intent.yaml is a person's statement that something is on purpose. If an agent could write it, a hostile line in a log or a page could make the agent silence the findings that matter, and the
// file would stop meaning "a person said so". Agents cannot write or edit it, in any way a tool or a shell can: only a person, in an editor.
const TARGET = /(^|[\\/\s'"=>])\.naki[\\/]intent\.ya?ml\b|\bintent\.ya?ml\b/i
const FILE_TOOLS = new Set(["write", "edit", "multiedit", "apply_patch", "patch"])
const READ_ONLY_VERB = /^\s*(cat|less|more|head|tail|grep|rg|ls|stat|wc|diff|bat)\b/

export const IntentGuard: Plugin = async () => ({
  "tool.execute.before": async (input, output) => {
    const args = (output.args ?? {}) as Record<string, unknown>
    const text = ["filePath", "path", "patch", "command"].flatMap((k) => (typeof args[k] === "string" ? [args[k] as string] : [])).join("\n")
    if (!TARGET.test(text)) return
    // a segment that mentions the file is a read only when it starts with a reading verb AND does not redirect output into the file (cat x >> intent.yaml is a write)
    const writes = (segment: string) => TARGET.test(segment) && (!READ_ONLY_VERB.test(segment) || />{1,2}\s*\S*intent\.ya?ml/i.test(segment))
    if (FILE_TOOLS.has(input.tool) || (input.tool === "bash" && text.split(/\s*(?:&&|;|\|\|?)\s*/).some(writes)))
      throw new Error("Blocked: .naki/intent.yaml is a person's statement that something is on purpose, and only a person edits it. Tell the user what you would declare (match, reason, owner, end date) and let them write it.")
  },
})
