import { expect, test } from "bun:test"
import { search } from "../tool/_shared/knowledge"

test("a question finds the section that answers it, in its own domain", () => {
  // two files speak about an OOM kill (the failure patterns and the signals that mislead): either may rank first, both must be found
  const hits = search("pods killed OOM memory limit restart", "sre")
  expect(hits.map((h) => h.source)).toContain("sre/failure-patterns.md")
  expect(hits[0]!.heading + hits[0]!.text).toMatch(/OOM/)
  expect(search("NAT gateway data transfer", "finops")[0]!.source).toBe("finops/cost-patterns.md")
  expect(search("vLLM TGI Triton", "cloud")[0]!.source).toBe("cloud/tool-comparisons.md")
})

test("a specialist does not see another domain, Cloud God (no domain) sees all, and nonsense finds nothing", () => {
  expect(search("KV cache quantisation batching", "sre").every((h) => h.source.startsWith("sre/"))).toBe(true)
  expect(search("KV cache quantisation batching")[0]!.source).toBe("mlops/serving-and-gpu.md")
  expect(search("zzzqqq xyzzy")).toEqual([])
  expect(search("the and for")).toEqual([])
})

// found by asking in Ukrainian: with no English word in the query, the English notes were not found at all
import { search as searchReal } from "../tool/_shared/knowledge"
import { englishFor } from "../tool/_shared/terms-uk"
test("a question with no English word finds the English notes", () => {
  const sources = (q: string, limit = 4) => searchReal(q, undefined, limit).map((h) => h.source)
  expect(sources("відкат ревізія")[0]).toBe("devops/rollback-rules.md")
  expect(sources("під не стартує OOM пам'ять").some((s) => s.startsWith("sre/"))).toBe(true)
  expect(sources("перезапуск конфіг не підхопився").length).toBeGreaterThan(0)
})
test("the Ukrainian stems map to the terms the notes use, by prefix", () => {
  expect(englishFor(["перезапустити", "ліміти"])).toEqual(expect.arrayContaining(["restart", "limit"]))
  expect(englishFor(["hello"])).toEqual([])
})
