import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { audit } from "../tool/_shared/audit"
import { evaluate, namespacesIn, parsePolicy, PolicyError } from "../tool/_shared/policy"
import { tempRoot } from "./helpers"

const rules = parsePolicy(`
rules:
  - name: no deletes in shop
    effect: deny
    reason: shop goes through change process
    match:
      command: 'kubectl\\s+delete'
      namespace: [shop]
  - name: no terraform destroy
    effect: deny
    reason: destroy needs a human
    match:
      command: 'terraform\\s+destroy'
`)

describe("policy is enforced from the command text", () => {
  test("a delete in the protected namespace is denied, with the reason", () => {
    expect(evaluate(rules, "kubectl delete deploy web -n shop")).toEqual({ effect: "deny", rule: "no deletes in shop", reason: "shop goes through change process" })
  })

  test("every spelling of the namespace flag is caught", () => {
    for (const c of ["kubectl delete pod x -nshop", "kubectl delete pod x -n=shop", "kubectl delete pod x --namespace shop", "kubectl delete pod x --namespace=shop", `kubectl delete pod x -n "shop"`])
      expect(evaluate(rules, c).effect).toBe("deny")
  })

  test("-A reaches the protected namespace, so it is denied too", () => {
    expect(evaluate(rules, "kubectl delete pod --all -A").effect).toBe("deny")
  })

  test("the same verb in another namespace is allowed", () => {
    expect(evaluate(rules, "kubectl delete pod x -n staging").effect).toBe("allow")
  })

  test("a rule without a namespace applies everywhere", () => {
    expect(evaluate(rules, "cd infra && terraform destroy -auto-approve").effect).toBe("deny")
  })

  test("read-only commands are not touched", () => {
    expect(evaluate(rules, "kubectl get pods -n shop").effect).toBe("allow")
  })

  test("namespacesIn stops at shell operators", () => {
    expect(namespacesIn("kubectl get pods -n shop; echo hi")).toEqual(["shop"])
  })
})

describe("a broken policy never loads half-way", () => {
  test("a rule without a reason is refused", () => {
    expect(() => parsePolicy("rules:\n  - name: x\n    effect: deny\n    match: {command: 'rm'}")).toThrow(PolicyError)
  })
  test("an invalid regular expression is refused", () => {
    expect(() => parsePolicy("rules:\n  - name: x\n    effect: deny\n    reason: r\n    match: {command: '('}")).toThrow(/regular expression/)
  })
  test("no rules list is refused", () => {
    expect(() => parsePolicy("foo: bar")).toThrow(/rules/)
  })
})

describe("audit log", () => {
  test("one JSON line per decision, readable by the owner only", async () => {
    const t = await tempRoot()
    await audit({ tool: "bash", command: "kubectl delete pod x -n shop", verdict: "deny", rule: "r" }, t.root)
    await audit({ tool: "bash", command: "kubectl get pods", verdict: "allow" }, t.root)
    const file = `${t.root}/.naki/audit.jsonl`
    const lines = (await readFile(file, "utf-8")).trim().split("\n").map((l) => JSON.parse(l))
    expect(lines.map((l) => l.verdict)).toEqual(["deny", "allow"])
    expect(lines[0].at).toBeTruthy()
    expect(((await Bun.file(file).stat()).mode & 0o777).toString(8)).toBe("600")
    await t.cleanup()
  })
})

// Borrowed from Codex's execpolicy: examples in a rule are checked when the policy loads.
test("a rule's examples are checked at load: a wrong one fails the load", () => {
  const rule = (ex: string) => `rules:\n  - name: x\n    effect: deny\n    reason: r\n    match: {command: 'kubectl\\s+delete'}\n    examples: ${ex}`
  expect(() => parsePolicy(rule("{match: ['kubectl delete pod a'], not_match: ['kubectl get pod a']}"))).not.toThrow()
  expect(() => parsePolicy(rule("{match: ['kubectl get pod a']}"))).toThrow(/does not match it/)
  expect(() => parsePolicy(rule("{not_match: ['kubectl delete pod a']}"))).toThrow(/rule matches it/)
  expect(() => parsePolicy(rule("{match: ['kubectl del\"\"ete pod a']}"))).not.toThrow() // the spelled-out form counts, as for a real command
})
