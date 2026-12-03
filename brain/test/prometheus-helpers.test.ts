import { expect, test } from "bun:test"
import { hideCredentials, parseDuration } from "../tool/_shared/prometheus"

test("a Prometheus URL with a password never reaches an error message", () => {
  expect(hideCredentials("https://bob:s3cret@prom.example.com:9090/")).toBe("https://prom.example.com:9090")
  expect(hideCredentials("http://localhost:9090")).toBe("http://localhost:9090")
  expect(hideCredentials("not a url //x:y@host")).not.toContain("y@")
})

test("durations in seconds and weeks are read, and a unit that is not known is not taken for seconds", () => {
  expect(parseDuration("30s")).toBe(30)
  expect(parseDuration("2w")).toBe(1209600)
  expect(parseDuration("6h")).toBe(21600)
  expect(parseDuration("")).toBe(3600)
  expect(parseDuration("5y")).toBe(3600)
  expect(parseDuration("90")).toBe(90)
})
