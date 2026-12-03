import { afterEach, expect, test } from "bun:test"

const real = globalThis.fetch
afterEach(() => (globalThis.fetch = real))

test("prices are returned with their source and date, and NA spot is not called unavailable", async () => {
  let asked = ""
  globalThis.fetch = (async (url: string) => {
    asked = String(url)
    return Response.json({ Prices: [{ InstanceType: "g6e.2xlarge", Cost: 2.8035, SpotPrice: "NA", Reserved1yPrice: "1.7662", Reserved3yPrice: "1.2111" }] })
  }) as unknown as typeof fetch
  const tool = (await import("../tool/aws-price")).default
  const result = (await tool.execute({ instance_types: ["g6e.2xlarge", "zz9.huge"], region: "eu-central-1" }, {} as never)) as { output: string }
  expect(asked).toContain("filter=g6e.2xlarge%2Czz9.huge&region=eu-central-1")
  expect(result.output).toContain("g6e.2xlarge | 2.8035 | 1.7662 | 1.2111 | NA")
  expect(result.output).toContain("no row returned for: zz9.huge")
  expect(result.output).toContain("not proof AWS does not offer it")
  expect(result.output).toMatch(/fetched \d{4}-\d{2}-\d{2}/)
})

test("a dead source says so and tells the model not to pass memory off as checked; bad input never reaches the network", async () => {
  globalThis.fetch = (async () => new Response("down", { status: 503 })) as unknown as typeof fetch
  const tool = (await import("../tool/aws-price")).default
  expect(((await tool.execute({ instance_types: ["c7i.2xlarge"] }, {} as never)) as { output: string }).output).toContain("mark them as estimates")
  let called = false
  globalThis.fetch = (async () => ((called = true), new Response("{}"))) as unknown as typeof fetch
  expect(((await tool.execute({ instance_types: ["rm -rf /"] }, {} as never)) as { output: string }).output).toContain("not valid")
  expect(((await tool.execute({ instance_types: ["c7i.2xlarge"], region: "../x" }, {} as never)) as { output: string }).output).toContain("not a region")
  expect(called).toBe(false)
})
