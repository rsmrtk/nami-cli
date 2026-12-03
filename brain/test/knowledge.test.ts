import { expect, test } from "bun:test"
import { search } from "../tool/_shared/knowledge"

test("a question finds the section that answers it, in its own domain", () => {
  const hit = search("pods killed OOM memory limit restart", "sre")[0]!
  expect(hit.source).toBe("sre/failure-patterns.md")
  expect(hit.heading + hit.text).toMatch(/OOM/)
  expect(search("NAT gateway data transfer", "finops")[0]!.source).toBe("finops/cost-patterns.md")
  expect(search("vLLM TGI Triton", "cloud")[0]!.source).toBe("cloud/tool-comparisons.md")
})

test("a specialist does not see another domain, Cloud God (no domain) sees all, and nonsense finds nothing", () => {
  expect(search("KV cache quantisation batching", "sre").every((h) => h.source.startsWith("sre/"))).toBe(true)
  expect(search("KV cache quantisation batching")[0]!.source).toBe("mlops/serving-and-gpu.md")
  expect(search("zzzqqq xyzzy")).toEqual([])
  expect(search("the and for")).toEqual([])
})
