import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { conflicts, list, parse, record, settle, type Finding } from "../tool/_shared/findings"
import { outcomeNote, retryClassOf } from "../tool/_shared/outcome"
import { externalDestinations, hostOf, isLocalHost } from "../tool/_shared/private-mode"

// Boundaries the mutation run showed were not pinned: the exact limits of a finding, which evidence types count as observed, which findings a conflict ignores, the shapes of address in a command.
const ok = { subject: "Deployment/x", kind: "cause", claim: "a claim long enough", evidence: [{ type: "command", ref: "kubectl get pods" }] }
const refused = (over: Record<string, unknown>) => {
  try {
    parse({ ...ok, ...over })
    return false
  } catch {
    return true
  }
}

test("limits are exact: subject 200, claim 8..600, ref 400", () => {
  expect(refused({ subject: "s".repeat(200) })).toBe(false)
  expect(refused({ subject: "s".repeat(201) })).toBe(true)
  expect(refused({ claim: "1234567" })).toBe(true)
  expect(refused({ claim: "12345678" })).toBe(false)
  expect(refused({ claim: "c".repeat(600) })).toBe(false)
  expect(refused({ claim: "c".repeat(601) })).toBe(true)
  expect(refused({ evidence: [{ type: "command", ref: "r".repeat(400) }] })).toBe(false)
  expect(refused({ evidence: [{ type: "command", ref: "r".repeat(401) }] })).toBe(true)
})

test("every evidence type that shows an observation counts for 'observed'; a finding or nothing does not; only ten could-not-checks are kept", () => {
  for (const type of ["command", "record", "file", "metric"]) expect(refused({ evidence: [{ type, ref: "x" }] }), type).toBe(false)
  expect(refused({ evidence: [{ type: "finding", ref: "F-1" }] })).toBe(true)
  expect(refused({ evidence: [{ type: "finding", ref: "F-1" }, { type: "metric", ref: "up" }] })).toBe(false) // one observing item among others is enough
  expect(parse({ ...ok, could_not_check: Array.from({ length: 15 }, (_, i) => `item ${i}`) }).could_not_check).toHaveLength(10)
  expect(parse({ ...ok, could_not_check: ["  ", "kept "] }).could_not_check).toEqual(["kept"])
})

test("conflicts ignore observations, rejected and deprecated findings, and one agent; the default window is three hours; a settle note is cut at 400", () => {
  const f = (id: string, agent: string, claim: string, over: Partial<Finding> = {}): Finding => ({ id, ts: "", session_id: "", agent, subject: "S", kind: "cause", claim, status: "observed", stated_confidence: "medium", evidence: [], could_not_check: [], superseded_by: "", note: "", ...over })
  expect(conflicts([f("1", "A", "one thing"), f("2", "B", "another thing")])).toHaveLength(1)
  expect(conflicts([f("1", "A", "one thing"), f("2", "B", "another thing", { status: "rejected" })])).toEqual([])
  expect(conflicts([f("1", "A", "one thing"), f("2", "B", "another thing", { status: "deprecated" })])).toEqual([])
  expect(conflicts([f("1", "A", "one thing"), f("2", "B", "another thing", { kind: "observation" }), f("3", "A", "x", { kind: "observation" })])).toEqual([])
  expect(conflicts([f("1", "A", "one thing"), f("2", "A", "another thing")])).toEqual([])
  const d = new Database(":memory:")
  const rec = record(d, { session_id: "s", agent: "A" }, ok, new Date("2026-12-04T10:00:00Z"))
  expect(list(d, {}, new Date("2026-12-04T12:59:00Z")).map((x) => x.id)).toEqual([rec.id]) // inside three hours
  expect(list(d, {}, new Date("2026-12-04T13:01:00Z"))).toEqual([]) // outside
  expect(settle(d, rec.id, "rejected", "n".repeat(500)).note).toHaveLength(400)
})

test("addresses: bracketed IPv6 with a port, octets above 255, a scheme-less name", () => {
  expect(isLocalHost("[::1]:8080")).toBe(true)
  expect(isLocalHost("[2001:db8::1]:8080")).toBe(false)
  expect(isLocalHost("::1")).toBe(true)
  expect(isLocalHost("10.0.0.256")).toBe(false)
  expect(isLocalHost("256.0.0.1")).toBe(false)
  expect(isLocalHost("10.0.300.1")).toBe(false)
  expect(isLocalHost("10.0.0.300")).toBe(false)
  expect(hostOf("example.com:8080/path")).toBe("example.com")
  expect(hostOf("https://example.com/x")).toBe("example.com")
})

test("every shape of destination in a command is seen: schemes, scp form, a bare address, a common top-level domain", () => {
  const ext = (c: string) => externalDestinations(c, {})
  expect(ext("curl ssh://host.example.net/x")).toEqual(["host.example.net"])
  expect(ext("git clone git://repo.example.org/x.git")).toEqual(["repo.example.org"])
  expect(ext("curl ftp://files.example.net/f")).toEqual(["files.example.net"])
  expect(ext("curl s3://bucket.example.com/key")).toEqual(["bucket.example.com"])
  expect(ext("curl gs://bucket.example.com/key")).toEqual(["bucket.example.com"])
  expect(ext("scp f deploy@box.example.net:/srv")).toEqual(["box.example.net"])
  expect(ext("curl 203.0.113.9:8080/x")).toEqual(["203.0.113.9"])
  expect(ext("curl api.example.dev/x")).toEqual(["api.example.dev"])
  expect(ext("curl 10.1.2.3/x")).toEqual([])
  expect(ext("curl -s localhost:9090/x https://example.org")).toEqual(["example.org"])
})

test("outcome: an ambiguous ending wins over 'not found', a clear refusal wins over everything, commands are named whole-word cut at 120 and with spaces collapsed", () => {
  expect(retryClassOf('Error from server (NotFound): not found; then: request timed out', true)).toBe("unknown_outcome")
  expect(retryClassOf('Error from server (NotFound): pods "x" not found', true)).toBe("never")
  expect(retryClassOf('Error from server (Forbidden): is forbidden; request timed out', true)).toBe("change_first")
  const long = "kubectl   scale    deploy/x --replicas=0 " + "y".repeat(200)
  const note = outcomeNote("request timed out", [long])!
  expect(note).toContain("kubectl scale deploy/x --replicas=0 ")
  expect(note).not.toContain("  ")
  expect(note).not.toContain("y".repeat(100))
  expect(outcomeNote("request timed out", ["kubectl scale a", "kubectl scale b"])).toContain("kubectl scale a ; kubectl scale b")
})
