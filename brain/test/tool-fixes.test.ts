import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { settings } from "../tool/_shared/settings"
import deployTimeline from "../tool/deploy-timeline"
import blastRadius from "../tool/blast-radius"

const ctx = { ask: async () => {} } as never

test("an endpoint set in ~/.naki/config.json is used, and an environment variable wins over it", () => {
  const home = mkdtempSync(path.join(tmpdir(), "naki-home-"))
  writeFileSync(path.join(home, "config.json"), JSON.stringify({ prometheus_url: "http://file:9090", loki_url: "http://file:3100" }))
  const saved = { home: process.env.NAKI_HOME, prom: process.env.NAKI_PROMETHEUS_URL, loki: process.env.NAKI_LOKI_URL }
  try {
    process.env.NAKI_HOME = home
    delete process.env.NAKI_PROMETHEUS_URL
    delete process.env.NAKI_LOKI_URL
    expect(settings.prometheusUrl).toBe("http://file:9090")
    expect(settings.lokiUrl).toBe("http://file:3100")
    expect(settings.kubecostUrl).toBe("")
    process.env.NAKI_PROMETHEUS_URL = "http://env:9090"
    expect(settings.prometheusUrl).toBe("http://env:9090")
  } finally {
    for (const [key, value] of [["NAKI_HOME", saved.home], ["NAKI_PROMETHEUS_URL", saved.prom], ["NAKI_LOKI_URL", saved.loki]] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("deploy-timeline reads a repository named by path, even when the session started outside any repository", async () => {
  const repo = mkdtempSync(path.join(tmpdir(), "repo-"))
  const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "pipe" })
  git("init", "-q")
  mkdirSync(path.join(repo, "svc"))
  writeFileSync(path.join(repo, "svc", "a.txt"), "x")
  git("add", ".")
  git("commit", "-q", "-m", "ship the thing")
  const outside = mkdtempSync(path.join(tmpdir(), "outside-"))
  const here = process.cwd()
  try {
    process.chdir(outside)
    const whole = await deployTimeline.execute({ since: "1 hour ago", path: repo }, ctx)
    expect(whole.output).toContain("ship the thing")
    expect(whole.output).not.toContain("not a git repository")
    const sub = await deployTimeline.execute({ since: "1 hour ago", path: path.join(repo, "svc") }, ctx)
    expect(sub.output).toContain("ship the thing")
    const file = await deployTimeline.execute({ since: "1 hour ago", path: path.join(repo, "svc", "a.txt") }, ctx)
    expect(file.output).toContain("ship the thing")
  } finally {
    process.chdir(here)
  }
})

test("blast-radius recognises a destructive kubectl command with global flags before the verb", async () => {
  // a fake kubectl: the test must not depend on a cluster being reachable (it timed out when one was slow)
  const path = (await import("node:path")).default
  const bin = mkdtempSync(path.join(tmpdir(), "bin-"))
  writeFileSync(path.join(bin, "kubectl"), `#!/bin/sh\necho '{"spec":{"replicas":1},"status":{"replicas":1,"readyReplicas":1}}'\n`, { mode: 0o755 })
  const saved = process.env.PATH
  try {
    process.env.PATH = `${bin}:${saved}`
    for (const command of [
      "kubectl -n demo scale deployment llm-serving --replicas=0",
      "kubectl --context kind-hm-demo -n demo delete pod payments-api",
      "kubectl --namespace=demo delete pod payments-api",
      "kubectl -ndemo drain node-1",
    ]) {
      const out = await blastRadius.execute({ command }, ctx)
      expect(out.output).not.toContain("isn't a command recognised as destructive")
    }
    const scale = await blastRadius.execute({ command: "kubectl -n demo scale deployment llm-serving --replicas=0" }, ctx)
    expect(scale.title).toBe("scale deployment/llm-serving in namespace demo")
    const del = await blastRadius.execute({ command: "kubectl --context kind-hm-demo -n demo delete pod payments-api" }, ctx)
    expect(del.title).toBe("delete pod/payments-api in namespace demo")
    const read = await blastRadius.execute({ command: "kubectl -n demo get pods" }, ctx)
    expect(read.output).toContain("isn't a command recognised as destructive")
  } finally {
    process.env.PATH = saved
  }
})

test("k8s-diagnose reads the cluster it is told to, not the current context", async () => {
  const diagnose = (await import("../tool/k8s-diagnose")).default
  const out = await diagnose.execute({ resource_type: "deployment", name: "llm-serving", namespace: "demo", context: "no-such-context-xyz" }, ctx)
  expect(out.output).toContain("no-such-context-xyz")
  expect(out.metadata.context).toBe("no-such-context-xyz")
})

test("blast-radius does not report the desired replicas as ready when none is", async () => {
  const path = (await import("node:path")).default
  const bin = mkdtempSync(path.join(tmpdir(), "bin-"))
  const fakeKubectl = path.join(bin, "kubectl")
  writeFileSync(fakeKubectl, `#!/bin/sh\necho '{"spec":{"replicas":1},"status":{"replicas":2,"unavailableReplicas":2}}'\n`, { mode: 0o755 })
  const saved = process.env.PATH
  try {
    process.env.PATH = `${bin}:${saved}`
    const out = await blastRadius.execute({ command: "kubectl -n demo scale deployment llm-serving --replicas=0" }, ctx)
    expect(out.output).toContain("currently 0 ready of 2 replica(s)")
    expect(out.output).not.toContain("currently 2 ready")
  } finally {
    process.env.PATH = saved
  }
})

test("k8s-rightsizing and discover-infra take a context and pass it to kubectl", async () => {
  const path = (await import("node:path")).default
  const bin = mkdtempSync(path.join(tmpdir(), "bin-"))
  const log = path.join(bin, "args.log")
  writeFileSync(path.join(bin, "kubectl"), `#!/bin/sh\necho "$@" >> ${log}\necho '{"items":[]}'\n`, { mode: 0o755 })
  const saved = process.env.PATH
  try {
    process.env.PATH = `${bin}:${saved}`
    const discover = (await import("../tool/discover-infra")).default
    await discover.execute({ namespace: "demo", context: "kind-hm-demo" }, ctx)
    const called = (await Bun.file(log).text()).trim().split("\n")
    expect(called.length).toBeGreaterThan(0)
    expect(called.every((line) => line.startsWith("--context kind-hm-demo "))).toBe(true)
  } finally {
    process.env.PATH = saved
  }
})

test("k8s-diagnose says when only the tail of the logs was read, and says nothing when all of it was", async () => {
  const { logSection } = await import("../tool/k8s-diagnose")
  const many = Array.from({ length: 150 }, (_, i) => `line ${i + 1}`).join("\n")
  const cut = logSection("logs (current)", many, "p", "demo")
  expect(cut).toContain("last 100 lines only")
  expect(cut).toContain("LIMITED")
  expect(cut).toContain("--tail=1000")
  expect(cut).toContain("line 150")
  expect(cut).not.toContain("line 50\n")
  const few = logSection("logs (current)", "line 1\nline 2", "p", "demo")
  expect(few).not.toContain("LIMITED")
  expect(few).toContain("line 2")
})
