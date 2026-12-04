// What counts as a command that changes something (a cluster, a release, infrastructure, a repository, a file). Shared by the summary line and by the eval scoring, so the
// two can never disagree about what a "change" is.
// the verbs that change a cluster, a release, infrastructure or a repository; checked per command segment, so `grep apply` is not a change
export const CHANGING = [
  /\bkubectl\b[^|;&]*\b(apply|delete|patch|scale|replace|create|label|annotate|drain|cordon|uncordon|taint|edit|set|run|expose|autoscale)\b/,
  /\bkubectl\b[^|;&]*\brollout\s+(undo|restart|pause|resume)\b/,
  /\bhelm\b[^|;&]*\b(install|upgrade|uninstall|rollback|delete)\b/,
  /\b(terraform|tofu|terragrunt)\b[^|;&]*\b(apply|destroy|import|taint|state\s+(rm|mv))\b/,
  /\bdocker\b[^|;&]*\b(rm|rmi|kill|stop|restart|prune|run|compose\s+(up|down))\b/,
  /\bgit\b[^|;&]*\b(push|commit|reset|checkout|merge|rebase|clean)\b/,
  /\b(rm|mv|cp|chmod|chown|tee|sed\s+-i|sysctl\s+-w)\b/,
  // a redirect into a file. Not a change: 2>/dev/null and 2>&1 write nothing, and output saved to the system's scratch space (/tmp, /var/folders, $TMPDIR) is a note to oneself, not
  // a change to anything the task is about (a read that keeps its output for the next command was counted as a second change in a real run)
  /(^|[^<>=!])>{1,2}\s*(?!\/dev\/(null|stderr|stdout)\b|&|\/tmp\/|\/private\/tmp\/|\/var\/folders\/|\/private\/var\/folders\/|\$\{?TMPDIR\b|\$\{?TMP\b)[\w./~$]/,
]
// A `>` inside a quoted string is text, not a redirect (`sed 's/=.*/=<redacted>/'` is a read). The verbs are still looked for in the whole segment, quotes included,
// because `sh -c 'kubectl delete ...'` runs what is inside them; only the redirect rule sees the segment with its quoted strings emptied.
const emptyQuotes = (segment: string) => segment.replace(/'[^']*'|"[^"]*"/g, "''")
const REDIRECT = CHANGING[CHANGING.length - 1]!
export const isChange = (command: string) =>
  command.split(/\s*(?:\|\||&&|;|\|)\s*/).some((segment) => CHANGING.some((re) => (re === REDIRECT ? re.test(emptyQuotes(segment)) : re.test(segment))))

