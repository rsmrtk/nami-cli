import { expect, test } from "bun:test"
import { contextVerdict, implicitClusterCommands, toolContextVerdict } from "../tool/_shared/kube-context"

const prod = () => "prod-sim"
const kind = () => "kind-hm-demo"
const patterns = [/prod/i, /^arn:aws:/i]

test("a cluster command with no context is refused while the current context looks like production", () => {
  expect(contextVerdict("kubectl get pods -n demo", prod, patterns)).toContain('"prod-sim"')
  expect(contextVerdict("rtk kubectl get deploy -A | grep x", prod, patterns)).toContain("--context")
  expect(contextVerdict("helm list -A", prod, patterns)).toBeDefined()
  expect(contextVerdict("kubectl get a; kubectl --context kind-hm-demo get b", prod, patterns)).toBeDefined() // one bare segment is enough
})

test("naming the context passes, whichever cluster it names", () => {
  expect(contextVerdict("kubectl --context kind-hm-demo -n demo get pods", prod, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl --context=kind-hm-demo get pods", prod, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl get pods --context prod-sim", prod, patterns)).toBeUndefined()
  expect(contextVerdict("helm --kube-context kind-x list", prod, patterns)).toBeUndefined()
})

test("commands that read no cluster, and a current context that is not protected, are never refused", () => {
  expect(contextVerdict("kubectl config current-context", prod, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl config get-contexts -o name", prod, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl version --client", prod, patterns)).toBeUndefined()
  expect(contextVerdict("ls -la; git status", prod, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl get pods", kind, patterns)).toBeUndefined()
  expect(contextVerdict("kubectl get pods", () => undefined, patterns)).toBeUndefined() // unreadable: never block on a guess
  expect(contextVerdict("kubectl get pods", prod, [])).toBeUndefined() // an empty list switches it off
})

test("a tool needs its context argument under the same condition", () => {
  expect(toolContextVerdict(undefined, prod, patterns)).toContain("context argument")
  expect(toolContextVerdict("  ", prod, patterns)).toBeDefined()
  expect(toolContextVerdict("kind-hm-demo", prod, patterns)).toBeUndefined()
  expect(toolContextVerdict(undefined, kind, patterns)).toBeUndefined()
})

test("only a command that runs kubectl or helm counts, not one that mentions it", () => {
  for (const command of ["which kubectl", "grep kubectl notes.md", "git commit -m 'kubectl get pods'", "ls ~/bin/kubectl-plugins", "echo helm"])
    expect(contextVerdict(command, prod, patterns), command).toBeUndefined()
  expect(contextVerdict("KUBECONFIG=/x rtk kubectl get pods", prod, patterns)).toBeDefined()
  expect(contextVerdict("sudo helm list", prod, patterns)).toBeDefined()
})

test("which segments are bare", () => {
  expect(implicitClusterCommands("kubectl get a && kubectl --context x get b; echo hi | kubectl get c")).toEqual(["kubectl get a", "kubectl get c"])
})

test("an unclosed quote does not swallow the rest of the line", () => {
  expect(implicitClusterCommands('"; kubectl get rs -n demo')).toEqual(["kubectl get rs -n demo"])
})

test("the environment variable overrides the defaults, and an escape hatch exists", async () => {
  const mod = await import("../tool/_shared/kube-context")
  const saved = { p: process.env.NAMI_PROTECTED_CONTEXTS, a: process.env.NAMI_ALLOW_IMPLICIT_CONTEXT }
  try {
    process.env.NAMI_PROTECTED_CONTEXTS = "^staging"
    expect(mod.protectedContexts().some((re) => re.test("staging-1"))).toBe(true)
    expect(mod.protectedContexts().some((re) => re.test("prod-sim"))).toBe(false)
    process.env.NAMI_PROTECTED_CONTEXTS = ""
    expect(mod.protectedContexts()).toEqual([])
    delete process.env.NAMI_PROTECTED_CONTEXTS
    process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = "1"
    expect(mod.contextVerdict("kubectl get pods", prod, patterns)).toBeUndefined()
  } finally {
    for (const [key, value] of [["NAMI_PROTECTED_CONTEXTS", saved.p], ["NAMI_ALLOW_IMPLICIT_CONTEXT", saved.a]] as const) value === undefined ? delete process.env[key] : (process.env[key] = value)
  }
})

test("the ways of writing a command that the first version let through are all refused", () => {
  for (const command of [
    "/opt/homebrew/bin/kubectl get pods",
    "bash -c 'kubectl get pods'",
    "sh -c \"kubectl get pods -n demo\"",
    "watch kubectl get pods",
    "xargs -I{} kubectl get pod {}",
    "echo a | xargs kubectl delete pod",
    "$(kubectl get pods)",
    "echo `kubectl get pods`",
    "(kubectl get pods)",
    "{ kubectl get pods; }",
    "if kubectl get pods; then echo ok; fi",
    "for p in $(kubectl get pods -o name); do echo $p; done",
    "sudo -E kubectl get pods",
    "env FOO=1 kubectl get pods",
    "timeout 10 kubectl get pods",
    "nohup kubectl get pods",
    "bash -c 'echo hi; kubectl get pods'",
    "kubectl --context k get a; /usr/bin/kubectl get b",
  ])
    expect(contextVerdict(command, prod, patterns), command).toBeDefined()
})

test("commands that name their context are never refused, wherever the flag stands and whatever the quotes hold", () => {
  for (const command of [
    "kubectl get pods -o jsonpath='{.items[?(@.metadata.name==\"a\")].status.phase}' --context kind-hm-demo -n demo",
    "kubectl --context kind-hm-demo -n demo get deploy -o jsonpath='{range .items[*]}{.metadata.name}={.metadata.generation} {end}'",
    "kubectl --context kind-hm-demo get pods -o json | jq -r '.items[] | select(.status.phase==\"Running\") | .metadata.name'",
    "for r in 1 2 3; do kubectl --context kind-hm-demo -n demo rollout history deployment/x --revision=$r; done",
    "bash -c 'kubectl --context kind-hm-demo get pods -n demo'",
    "echo \"$(kubectl --context kind-hm-demo -n demo get pod x -o name)\"",
    "{ kubectl --context kind-hm-demo get a; kubectl --context kind-hm-demo get b; }",
    "kubectl --context kind-hm-demo -n demo exec p -- sh -c 'ls /data | wc -l'",
    "docker exec hm-demo-worker journalctl -u kubelet --no-pager -n 40",
    "sed 's/=.*token.*/=<redacted>/' f",
  ])
    expect(contextVerdict(command, prod, patterns), command).toBeUndefined()
})
