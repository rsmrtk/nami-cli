import { expect, test } from "bun:test"
import { contextProtection } from "./brain-db"

test("a production-looking context is guarded, a lab one says nothing, and the switches are honoured", () => {
  const saved = { p: process.env.NAMI_PROTECTED_CONTEXTS, a: process.env.NAMI_ALLOW_IMPLICIT_CONTEXT }
  try {
    delete process.env.NAMI_PROTECTED_CONTEXTS
    delete process.env.NAMI_ALLOW_IMPLICIT_CONTEXT
    expect(contextProtection("kind-hm-demo")).toBeUndefined()
    expect(contextProtection("")).toBeUndefined()
    expect(["guarded", "open"]).toContain(contextProtection("prod-sim")!) // which one depends on whether this machine has the guard installed
    process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = "1"
    expect(contextProtection("prod-sim")).toBe("open")
    delete process.env.NAMI_ALLOW_IMPLICIT_CONTEXT
    process.env.NAMI_PROTECTED_CONTEXTS = "^staging"
    expect(contextProtection("prod-sim")).toBeUndefined()
    expect(["guarded", "open"]).toContain(contextProtection("staging-1")!)
  } finally {
    for (const [key, value] of [["NAMI_PROTECTED_CONTEXTS", saved.p], ["NAMI_ALLOW_IMPLICIT_CONTEXT", saved.a]] as const) value === undefined ? delete process.env[key] : (process.env[key] = value)
  }
})
