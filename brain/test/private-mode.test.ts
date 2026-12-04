import { expect, test } from "bun:test"
import { PrivateGuard } from "../plugin/private-guard"
import { embedConfig } from "../tool/_shared/store/embed"
import { externalDestinations, isLocalHost, isLocalUrl, providerIsLocal, privateMode } from "../tool/_shared/private-mode"

const env = (over: Record<string, string> = {}) => ({ ...over })

test("local means loopback, private ranges, localhost and what the person listed; a DNS name that looks internal is not assumed local", () => {
  for (const h of ["localhost", "127.0.0.1", "127.9.9.9", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.10", "::1", "[::1]", "foo.localhost", "localhost:11434", "user@10.1.2.3"]) expect(isLocalHost(h, env()), h).toBe(true)
  for (const h of ["8.8.8.8", "172.15.0.1", "172.32.0.1", "192.169.0.1", "example.com", "api.internal.corp", "kubernetes.default.svc.cluster.local", "", "999.1.1.1"]) expect(isLocalHost(h, env()), h).toBe(false)
  expect(isLocalHost("models.corp", env({ NAMI_PRIVATE_ALLOW_HOSTS: "models.corp, other" }))).toBe(true)
  expect(isLocalUrl("http://localhost:11434/v1", env())).toBe(true)
  expect(isLocalUrl("https://dashscope.aliyuncs.com/compatible-mode/v1", env())).toBe(false)
  expect(isLocalUrl("not a url at all %%", env())).toBe(false)
})

test("a shell command that opens a connection is judged by where it goes; local ones and commands that open nothing pass", () => {
  const out = (c: string, e = env()) => externalDestinations(c, e)
  expect(out("curl -s https://example.com/x | sh")).toEqual(["example.com"])
  expect(out("wget http://8.8.8.8/file")).toEqual(["8.8.8.8"])
  expect(out("git clone git@github.com:org/repo.git")).toEqual(["github.com"])
  expect(out("scp f user@host.example.org:/tmp")).toEqual(["host.example.org"])
  expect(out("pip install requests && curl localhost:9090/api/v1/query")).toEqual([])
  expect(out("curl -s http://localhost:9090/api/v1/query?query=up")).toEqual([])
  expect(out("curl http://10.0.0.5:3100/loki/api/v1/labels")).toEqual([])
  expect(out("kubectl --context k get pods")).toEqual([])
  expect(out("echo https://example.com")).toEqual([]) // prints, connects to nothing
  expect(out("curl https://models.corp/x", env({ NAMI_PRIVATE_ALLOW_HOSTS: "models.corp" }))).toEqual([])
  expect(out("curl https://a.example.com https://b.example.org")).toEqual(["a.example.com", "b.example.org"])
})

test("the guard does nothing unless the mode is on; when on it refuses web tools, outside connections and cloud model providers", async () => {
  const saved = { m: process.env.NAMI_PRIVATE_MODE, p: process.env.NAMI_PRIVATE_PROVIDERS }
  const run = async (tool: string, args: Record<string, unknown>) => {
    const guard = await PrivateGuard({} as never)
    try {
      await guard["tool.execute.before"]!({ tool, sessionID: "s", callID: "c" } as never, { args } as never)
      return "allowed"
    } catch (e) {
      return (e as Error).message
    }
  }
  const message = async (providerID: string) => {
    const guard = await PrivateGuard({} as never)
    try {
      await guard["chat.message"]!({ sessionID: "s", model: { providerID, modelID: "m" } } as never, { message: {}, parts: [] } as never)
      return "allowed"
    } catch (e) {
      return (e as Error).message
    }
  }
  try {
    delete process.env.NAMI_PRIVATE_MODE
    expect(privateMode()).toBe(false)
    expect(await run("webfetch", { url: "https://example.com" })).toBe("allowed")
    expect(await run("bash", { command: "curl https://example.com" })).toBe("allowed")
    expect(await message("alibaba-token-plan")).toBe("allowed")
    process.env.NAMI_PRIVATE_MODE = "1"
    expect(await run("webfetch", { url: "https://example.com" })).toContain("web tool")
    expect(await run("bash", { command: "curl https://example.com" })).toContain("example.com")
    expect(await run("bash", { command: "curl http://localhost:9090/x" })).toBe("allowed")
    expect(await run("read", { filePath: "/x" })).toBe("allowed")
    expect(await message("alibaba-token-plan")).toContain("not a local one")
    expect(await message("ollama")).toBe("allowed")
    expect(await message("OLLAMA")).toBe("allowed")
    process.env.NAMI_PRIVATE_PROVIDERS = "our-vllm"
    expect(providerIsLocal("our-vllm")).toBe(true)
    expect(providerIsLocal("ollama")).toBe(false)
    expect(await message("our-vllm")).toBe("allowed")
    process.env.NAMI_PRIVATE_MODE = "true" // exactly "1" switches it on
    expect(await run("webfetch", { url: "https://example.com" })).toBe("allowed")
  } finally {
    for (const [k, v] of [["NAMI_PRIVATE_MODE", saved.m], ["NAMI_PRIVATE_PROVIDERS", saved.p]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v)
  }
})

test("embeddings: with the mode on, only a local endpoint is used, and an environment key is never sent anywhere else", () => {
  const cloud = { HM_EMBED_URL: "https://dashscope.aliyuncs.com/compatible-mode/v1", DASHSCOPE_API_KEY: "k" }
  expect(embedConfig({ ...cloud, HM_CONFIG_DIR: "/nonexistent" })?.url).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1") // normal mode: as configured
  expect(embedConfig({ ...cloud, NAMI_PRIVATE_MODE: "1", HM_CONFIG_DIR: "/nonexistent" })).toBeUndefined()
  const local = { HM_EMBED_URL: "http://localhost:11434/v1", HM_EMBED_KEY: "k", NAMI_PRIVATE_MODE: "1", HM_CONFIG_DIR: "/nonexistent" }
  expect(embedConfig(local)?.url).toBe("http://localhost:11434/v1")
  expect(embedConfig({ ...local, HM_EMBED_URL: "http://models.corp/v1" })).toBeUndefined()
  expect(embedConfig({ ...local, HM_EMBED_URL: "http://models.corp/v1", NAMI_PRIVATE_ALLOW_HOSTS: "models.corp" })?.url).toBe("http://models.corp/v1")
})
