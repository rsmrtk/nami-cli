import { expect, test } from "bun:test"
import { outcomeNote, retryClassOf } from "../tool/_shared/outcome"

test("a change that timed out or lost its connection may have taken effect; a refusal or a clear failure may not", () => {
  const cases: [string, boolean, string][] = [
    ["Error from server (Timeout): the server was unable to return a response in the time allotted", true, "unknown_outcome"],
    ["Unable to connect to the server: net/http: TLS handshake timeout", true, "unknown_outcome"],
    ["error: unexpected EOF", true, "unknown_outcome"],
    ["Error from server: etcdserver: request timed out", true, "unknown_outcome"],
    ["Get https://x: context deadline exceeded (Client.Timeout exceeded while awaiting headers)", true, "unknown_outcome"],
    ["Get https://x: context deadline exceeded", false, "same_call"], // a read may simply be run again
    ['Error from server (Forbidden): deployments.apps "x" is forbidden: User "u" cannot patch', true, "change_first"],
    ["Blocked: the current kubectl context is prod-sim", true, "change_first"],
    ['Error from server (NotFound): deployments.apps "x" not found', true, "never"],
    ["deployment.apps/x scaled", true, "succeeded"],
    ["NAME  READY\nweb  1/1", false, "succeeded"],
    ['Error from server (Invalid): Deployment.apps "x" is invalid: spec.replicas: Invalid value: -1', true, "change_first"],
  ]
  for (const [output, changes, expected] of cases) expect(retryClassOf(output, changes), output).toBe(expected)
})

test("the note is only for an ambiguous ending of a change, names the command, and forbids the blind retry", () => {
  const timed = "Error from server (Timeout): the server was unable to return a response"
  const note = outcomeNote(timed, ["kubectl -n demo scale deploy/x --replicas=0"])!
  expect(note).toContain("OUTCOME UNKNOWN")
  expect(note).toContain("scale deploy/x --replicas=0")
  expect(note).toContain("Do not repeat it")
  expect(outcomeNote("deployment.apps/x scaled", ["kubectl scale"])).toBeUndefined()
  expect(outcomeNote('Error from server (NotFound): not found', ["kubectl delete pod x"])).toBeUndefined()
  expect(outcomeNote('Error from server (Forbidden): is forbidden', ["kubectl delete pod x"])).toBeUndefined()
  expect(outcomeNote(timed, ["kubectl scale first-one", "kubectl scale second-one", "kubectl scale third-one"])!.includes("third-one")).toBe(false) // at most two commands are named
})
