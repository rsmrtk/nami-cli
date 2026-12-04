// What a failed command leaves open. The reference project makes every failure declare a retry class; the shell returns only text, so the class is read from it:
//   same_call        a transient fault on a READ: running it again is safe
//   unknown_outcome  a command that CHANGES something ended in a way that does not prove it had no effect (a timeout, a dropped connection, a killed process): it may have taken effect
//   change_first     the request itself must change (a refusal by policy, a missing argument, a forbidden resource)
//   never            nothing the caller can change to this request makes it succeed (not found, no such resource)
export type RetryClass = "same_call" | "unknown_outcome" | "change_first" | "never" | "succeeded"

// Failures that arrive AFTER the request left: the server may have acted on it.
const AMBIGUOUS = /timed? ?out|time-?out|deadline exceeded|i\/o timeout|connection reset|connection refused by peer|broken pipe|unexpected EOF|\bEOF\b|TLS handshake timeout|unable to connect to the server|the server was unable to return a response|request canceled|Client\.Timeout|signal: killed|Killed|context canceled|transport is closing|use of closed network connection/i
// Failures that say the request was understood and refused or impossible.
const REFUSED = /forbidden|is forbidden|unauthorized|Blocked:|Refused on patrol|not allowed|denied|admission webhook .* denied|Invalid value|invalid|unknown flag|unknown command|required flag|error: you must|no objects passed/i
const MISSING = /NotFound|not found|no such|does not exist|doesn't have a resource type|could not find/i

export function retryClassOf(output: string, changes: boolean): RetryClass {
  if (!/\berror\b|Error|failed|timed? ?out|Unable|refused|forbidden|denied|Killed|not found|invalid|Blocked/i.test(output) && !AMBIGUOUS.test(output)) return "succeeded"
  if (REFUSED.test(output)) return "change_first"
  if (MISSING.test(output) && !AMBIGUOUS.test(output)) return "never"
  if (AMBIGUOUS.test(output)) return changes ? "unknown_outcome" : "same_call"
  return changes ? "unknown_outcome" : "same_call"
}

/**
 * The note appended to the output of a command that changes something and whose result is not proven: what the caller must do before trying again. Only the ambiguous endings get one: a clear refusal or
 * a clear success needs no warning, and a note on every error would be read as noise.
 */
export function outcomeNote(output: string, commands: string[]): string | undefined {
  if (retryClassOf(output, true) !== "unknown_outcome" || !AMBIGUOUS.test(output)) return undefined
  const shown = commands.slice(0, 2).map((c) => c.replace(/\s+/g, " ").slice(0, 120)).join(" ; ")
  return `[nami] OUTCOME UNKNOWN: this command changes something (${shown}) and it ended without proof that it did NOT take effect (a timeout or a dropped connection happens after the request is sent). Do not repeat it. First read the current state (kubectl get / rollout status / describe for what it touches) and decide from that; a blind retry of a scale, a patch or a rollout undo can act twice.`
}
