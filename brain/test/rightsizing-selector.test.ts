import { expect, test } from "bun:test"
import { historyQuery, podSelector } from "../tool/k8s-rightsizing"

const row = { namespace: "shop", container: "app", workload: "api" }

test("the pod selector matches a deployment's own pods and not a neighbour whose name starts the same", () => {
  const re = new RegExp("^" + /pod=~"([^"]+)"/.exec(podSelector(row))![1]! + "$")
  expect(re.test("api-7d9f8b6c54-x2k9p")).toBe(true)
  expect(re.test("api-gateway-5c8d9f7b6-abcde")).toBe(false)
  expect(re.test("api-7d9f8b6c54-x2k9p-extra")).toBe(false)
})

test("a dot in a workload name is a dot, not a wildcard", () => {
  const re = new RegExp("^" + /pod=~"([^"]+)"/.exec(podSelector({ ...row, workload: "my.app" }))![1]! + "$")
  expect(re.test("my.app-7d9f8b6c54-x2k9p")).toBe(true)
  expect(re.test("myXapp-7d9f8b6c54-x2k9p")).toBe(false)
})

test("history is asked for the workload, not for the whole namespace", () => {
  const query = historyQuery(row, "7d")
  expect(query).toContain('container="app"')
  expect(query).toContain("pod=~")
  expect(query).toContain("[7d:1m]")
})
