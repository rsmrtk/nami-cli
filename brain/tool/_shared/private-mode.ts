// A private mode: nothing the agent reads or writes leaves the machine (or the network the customer controls). It is a set of CHECKS at the places data can leave, not a sandbox:
//   - the web tools are refused
//   - a shell command that talks to a host that is not local (curl, wget, ssh, scp, git over http(s)/ssh, nc, rsync) is refused
//   - embeddings are computed only at a local endpoint
//   - the model provider of a message must be a local one
// Local means loopback, a private address range, `localhost` and the hosts the person listed (NAMI_PRIVATE_ALLOW_HOSTS). A name that merely looks internal (`*.corp`, `*.svc.cluster.local`) is NOT assumed local:
// DNS names can point anywhere, so they have to be listed on purpose.
export const privateMode = (env: Record<string, string | undefined> = process.env) => env.NAMI_PRIVATE_MODE === "1"

const allowed = (env: Record<string, string | undefined>) => (env.NAMI_PRIVATE_ALLOW_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)

export function isLocalHost(host: string, env: Record<string, string | undefined> = process.env): boolean {
  let h = host.trim().toLowerCase().replace(/^[^@/]*@/, "")
  // [::1]:80 -> ::1; host:80 -> host; a bare IPv6 address has several colons and no port to strip
  if (h.startsWith("[")) h = h.slice(1, h.indexOf("]") === -1 ? undefined : h.indexOf("]"))
  else if ((h.match(/:/g) ?? []).length === 1) h = h.replace(/:\d+$/, "")
  if (!h) return false
  if (h === "localhost" || h.endsWith(".localhost") || h === "::1") return true
  if (allowed(env).includes(h)) return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return false
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function hostOf(url: string): string | undefined {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `http://${url}`).hostname
  } catch {
    return undefined
  }
}

export const isLocalUrl = (url: string, env: Record<string, string | undefined> = process.env) => {
  const host = hostOf(url)
  return !!host && isLocalHost(host, env)
}

// commands that open a connection, and where the destination stands in them
// (a word like https is a URL scheme, not a command: `echo https://example.com` connects to nothing). Interpreters that open sockets themselves (python -c, node -e) are NOT recognised: say so, do not pretend.
const NETWORK = /\b(curl|wget|nc|ncat|netcat|telnet|ssh|scp|sftp|rsync|ftp|git|docker\s+pull|docker\s+push|pip\s+install|npm\s+(install|i)|brew\s+install)\b/
const URL_LIKE = /\b(?:https?|ssh|git|ftp|s3|gs)s?:\/\/[^\s'"`)]+|\b[\w.-]+@[\w.-]+:[\w./~-]+|(?<![\w/.-])(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?![\w.-])|(?<![\w/@.-])[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|cloud|ai|ru|cn|co|app|sh|xyz|info|eu|de|ua)(?::\d+)?\b/gi

/** The destinations in a shell command that are not local, when the command opens a connection at all. */
export function externalDestinations(command: string, env: Record<string, string | undefined> = process.env): string[] {
  if (!NETWORK.test(command)) return []
  const hosts = new Set<string>()
  for (const m of command.matchAll(URL_LIKE)) {
    const raw = m[0]
    const scp = /^([\w.-]+)@([\w.-]+):/.exec(raw)
    const host = scp ? scp[2]! : hostOf(raw)
    if (host && !isLocalHost(host, env)) hosts.add(host)
  }
  return [...hosts]
}

const LOCAL_PROVIDERS = ["ollama", "lmstudio", "llama.cpp", "llamacpp", "vllm", "local"]
export const providerIsLocal = (providerID: string, env: Record<string, string | undefined> = process.env) =>
  (env.NAMI_PRIVATE_PROVIDERS ?? LOCAL_PROVIDERS.join(",")).split(",").map((p) => p.trim().toLowerCase()).filter(Boolean).includes(providerID.toLowerCase())

export const WEB_TOOLS = new Set(["webfetch", "websearch", "web_fetch", "web_search", "http_fetch"])
