import { expect, test } from "bun:test"
import { evaluate, parsePolicy } from "../tool/_shared/policy"

const rules = parsePolicy(`rules:
  - name: prod is frozen
    effect: deny
    reason: change freeze
    match: { command: 'kubectl\\s.*delete', namespace: prod }
  - name: staging is open
    effect: allow
    reason: ok
    match: { command: 'kubectl\\s.*delete', namespace: staging }
`)

test("a deny scoped to a namespace also stops a command that names none, an allow does not widen on one", () => {
  expect(evaluate(rules, "kubectl delete pod a -n prod").effect).toBe("deny")
  expect(evaluate(rules, "kubectl delete pod a").effect).toBe("deny") // the default namespace is unknown: blocked
  expect(evaluate(rules, "kubectl delete pod a -n staging").rule).toBe("staging is open")
  expect(evaluate(rules, "kubectl delete pod a -n other").effect).toBe("allow")
  const onlyAllow = parsePolicy(`rules:\n  - name: a\n    effect: allow\n    reason: r\n    match: { command: 'x', namespace: staging }\n`)
  expect(evaluate(onlyAllow, "x").rule).toBeUndefined() // not matched: no namespace was read
})
