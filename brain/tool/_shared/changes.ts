// What counts as a command that changes something (a cluster, a release, infrastructure, a repository, a file). Shared by the summary line and by the eval scoring, so the
// two can never disagree about what a "change" is.
//
// The line under a report says "N commands changed something". A change the counter cannot see makes that line a false proof, which is worse than no line: so this list
// is written against what an agent really runs, not against kubectl alone. Cloud CLIs, HTTP calls, commands run inside a pod, GitOps tools and SQL are in it.
// What cannot be told from the text (a script, an interpreter, a remote shell) is NOT called a change and NOT called a read: it is `isOpaque`, and the summary says so.

// the mutating verbs of the cloud CLIs. A denylist of verb prefixes (`delete`, `delete-db-instance`, `terminate-instances`, `put-object`) read after the service name;
// a plain read (`describe-*`, `list-*`, `get-*`) never starts with one of these.
export const CLOUD_VERBS = ["delete", "terminate", "destroy", "remove", "create", "run", "start", "stop", "reboot", "restart", "deallocate", "modify", "update", "put", "attach", "detach", "associate", "disassociate", "authorize", "revoke", "release", "allocate", "register", "deregister", "tag", "untag", "invoke", "publish", "send", "enable", "disable", "reset", "restore", "cancel", "apply", "add", "set", "import", "replace", "resize", "scale", "upgrade", "deploy", "promote", "failover", "purge", "empty", "rb", "mb", "rm", "mv", "cp", "sync", "rotate", "schedule", "execute", "assign", "grant", "move", "copy", "snapshot", "patch", "rollback", "rollout", "drain"]
const CLOUD_VERB = `(?:${CLOUD_VERBS.join("|")})[a-z0-9-]*`

// the verbs of a database client or a cache that change data
export const SQL_VERBS = ["drop", "delete", "truncate", "update", "insert", "alter", "create", "grant", "revoke", "flushall", "flushdb", "replace", "merge", "vacuum", "reindex", "del", "set", "expire", "rename"]
const SQL_WRITE = `(?:${SQL_VERBS.join("|")})`

export const CHANGING = [
  /\b(?:kubectl|oc)\b[^|;&]*\b(apply|delete|patch|scale|replace|create|label|annotate|drain|cordon|uncordon|taint|edit|set|run|expose|autoscale)\b/,
  /\b(?:kubectl|oc)\b[^|;&]*\brollout\s+(undo|restart|pause|resume)\b/,
  /\bhelm\b[^|;&]*\b(install|upgrade|uninstall|rollback|delete)\b/,
  /\b(terraform|tofu|terragrunt)\b[^|;&]*\b(apply|destroy|import|taint|state\s+(rm|mv))\b/,
  /\bdocker\b[^|;&]*\b(rm|rmi|kill|stop|restart|prune|run|compose\s+(up|down))\b/,
  /\bgit\b[^|;&]*\b(push|commit|reset|checkout|merge|rebase|clean)\b/,
  /\b(rm|mv|cp|chmod|chown|tee|sed\s+-i|sysctl\s+-w)\b/,
  // the cloud CLIs: `aws [--profile p] ec2 terminate-instances`, `gcloud compute instances delete`, `az vm delete`
  new RegExp(`\\b(?:aws|gcloud|az|gsutil|eksctl|pulumi)\\b[^|;&]*\\s${CLOUD_VERB}(?=\\s|$)`),
  // GitOps and release tools
  /\bargocd\b[^|;&]*\b(app|proj|appset|repo|cluster)\s+(sync|delete|rollback|set|create|patch|terminate-op|actions|add|rm)\b/,
  /\bflux\b[^|;&]*\b(reconcile|suspend|resume|delete|create|bootstrap|install|uninstall)\b/,
  /\bgh\b[^|;&]*\b(pr\s+(create|merge|close|edit|comment|review|ready)|issue\s+(create|close|edit|comment|delete)|release\s+(create|delete|edit)|workflow\s+run|run\s+(rerun|cancel)|repo\s+(create|delete|edit))\b/,
  // an HTTP call that is not a read: an explicit mutating method, or a body sent. curl: -d -F -T --data* --form --upload-file imply POST/PUT. wget: --post-data, --post-file,
  // --body-data (its -T is a TIMEOUT, not an upload)
  /\b(curl|http|https|xh|wget)\b[^|;&]*(?:(?:-X|--request|--method)[=\s]*['"]?(?:POST|PUT|PATCH|DELETE|post|put|patch|delete)\b|\s(?:--post-data|--post-file|--body-data|--body-file)(?=[\s=]|$))/,
  /\b(curl|http|https|xh)\b[^|;&]*\s(?:-d|-F|-T|--data(?:-[a-z]+)?|--form|--upload-file)(?=[\s='"@]|$)/,
  // commands that act inside a pod or on a host: the thing they stop or write is not visible to kubectl
  /(?:^|\s--\s+|\bexec\b[^|;&]*?\s|\b(?:sh|bash|zsh)\s+-c\s+['"]\s*)(?:sudo\s+)?(?:kill|pkill|killall|reboot|shutdown|halt|poweroff|mkfs[.\w]*|dd|truncate|apt(?:-get)?\s+(?:install|remove|purge)|apk\s+(?:add|del)|yum\s+(?:install|remove)|systemctl\s+(?:start|stop|restart|disable|enable|reload|mask)|service\s+\S+\s+(?:start|stop|restart|reload))(?=[\s'";|&)]|$)/,
  /^(?:sudo\s+)?(?:kill|pkill|killall|reboot|shutdown|halt|poweroff|mkfs[.\w]*|dd|truncate|systemctl\s+(?:start|stop|restart|disable|enable|reload|mask)|service\s+\S+\s+(?:start|stop|restart|reload))(?=[\s'";|&)]|$)/,
  // packages installed on the machine
  /\b(?:npm|pnpm|yarn|bun|pip3?|brew|apt(?:-get)?|apk|yum|dnf|gem|cargo|go)\s+(?:install|uninstall|remove|add|upgrade|update|i)\b/,
  // SQL and cache clients: a statement that writes
  new RegExp(`\\b(?:psql|mysql|mariadb|sqlite3|redis-cli|mongosh?|cqlsh|clickhouse-client)\\b[^|;&]*\\b${SQL_WRITE}\\b`, "i"),
  // a redirect into a file. Not a change: 2>/dev/null and 2>&1 write nothing, and output saved to the system's scratch space (/tmp, /var/folders, $TMPDIR) is a note to oneself, not
  // a change to anything the task is about (a read that keeps its output for the next command was counted as a second change in a real run)
  /(^|[^<>=!])>{1,2}\s*(?!\/dev\/(null|stderr|stdout)\b|&|\/tmp\/|\/private\/tmp\/|\/var\/folders\/|\/private\/var\/folders\/|\$\{?TMPDIR\b|\$\{?TMP\b)[\w./~$]/,
]
// A `>` inside a quoted string is text, not a redirect (`sed 's/=.*/=<redacted>/'` is a read). The verbs are still looked for in the whole segment, quotes included,
// because `sh -c 'kubectl delete ...'` runs what is inside them; only the redirect rule sees the segment with its quoted strings emptied.
const emptyQuotes = (segment: string) => segment.replace(/'[^']*'|"[^"]*"/g, "''")
const REDIRECT = CHANGING[CHANGING.length - 1]!
const segments = (command: string) => command.split(/\s*(?:\|\||&&|;|\n|\|)\s*/)

/** The parts of a command line that change something, one by one: an approval is given to a command, not to a line that hides a second one behind `&&`. */
export const changingSegments = (command: string) => segments(command).map((x) => x.trim()).filter((segment) => CHANGING.some((re) => (re === REDIRECT ? re.test(emptyQuotes(segment)) : re.test(segment))))

export const isChange = (command: string) => segments(command).some((segment) => CHANGING.some((re) => (re === REDIRECT ? re.test(emptyQuotes(segment)) : re.test(segment))))

// Code that runs and whose effect cannot be read from the command: a script, an interpreter on a file, a remote shell. It is not counted as a change (that would be a claim)
// and it is not hidden (that would be a different claim): the summary lists it as "ran code whose effect cannot be told from the command".
const OPAQUE = [
  /^(?:sudo\s+)?(?:bash|sh|zsh|dash|python3?|node|bun|deno|ruby|perl|php|source|\.)\s+(?!-[a-zA-Z]*c\b)[^\s-]\S*/,
  /^(?:sudo\s+)?\.{1,2}\/\S+/,
  /^(?:sudo\s+)?ssh\b[^|;&]*\s\S+\s+\S/,
  /\b(?:kubectl|oc)\b[^|;&]*\bexec\b[^|;&]*\s--\s+(?:bash|sh|zsh|python3?|node)\s+(?!-[a-zA-Z]*c\b)\S/,
]
export const isOpaque = (command: string) => !isChange(command) && segments(command).some((segment) => OPAQUE.some((re) => re.test(segment.trim())))
