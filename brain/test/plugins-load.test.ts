import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import path from "node:path"

// nami calls every export of a plugin file as a plugin and fails to load the file if one is not. This is how a helper
// exported next to a plugin once broke the policy guard without any test noticing.
test("every export of every plugin file is a plugin that returns hooks", async () => {
  const dir = path.join(import.meta.dir, "..", "plugin")
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
    const mod = await import(path.join(dir, file))
    for (const [name, fn] of Object.entries(mod)) {
      expect(typeof fn, `${file}: ${name}`).toBe("function")
      const hooks = await (fn as (c: unknown) => Promise<unknown>)({ directory: dir })
      expect(typeof hooks, `${file}: ${name}`).toBe("object")
    }
  }
})
