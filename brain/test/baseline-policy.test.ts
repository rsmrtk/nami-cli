import { expect, test } from "bun:test"
import path from "node:path"
import { baselineRules } from "../tool/_shared/baseline"
import { evaluate } from "../tool/_shared/policy"

test("the Cloud God policy is loaded by default, from the brain folder", () => {
  const rules = baselineRules([path.join(import.meta.dir, "..")])
  expect(rules.length).toBeGreaterThan(3)
  expect(evaluate(rules, "terraform destroy -auto-approve").effect).toBe("deny")
  expect(evaluate(rules, "kubectl get pods -n shop").effect).toBe("allow")
})
