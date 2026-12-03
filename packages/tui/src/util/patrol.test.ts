import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.NAMI_STATE_DIR = mkdtempSync(path.join(tmpdir(), "patrol-state-"))
const { guardAlive, onPatrol, putOnPatrol, takeOffPatrol } = await import("./patrol")

test("the state file the guard reads says which sessions are on shift", () => {
  putOnPatrol("s1", "HighLatency")
  expect(onPatrol("s1")).toBe(true)
  expect(onPatrol("s2")).toBe(false)
  takeOffPatrol("s1")
  expect(onPatrol("s1")).toBe(false)
})

test("without the guard's heartbeat a shift is not allowed to start", () => {
  expect(guardAlive()).toBe(false)
  writeFileSync(path.join(process.env.NAMI_STATE_DIR!, "guard.json"), JSON.stringify({ pid: process.pid }))
  expect(guardAlive()).toBe(true)
  writeFileSync(path.join(process.env.NAMI_STATE_DIR!, "guard.json"), JSON.stringify({ pid: 2 ** 22 + 12345 }))
  expect(guardAlive()).toBe(false)
})
