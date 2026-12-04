import { expect, test } from "bun:test"
import { commandsIn, contextVerdict, implicitClusterCommands, runsClusterTool } from "../tool/_shared/kube-context"

// The expectations come from what a POSIX shell does with each line, written down before looking at the parser's output: a mutation run showed that nested substitutions, backticks, escapes and groups
// were not covered at all (38 of 98 mutants of this file survived the first test suite).
const CASES: [string, string, string[]][] = [
  ["plain", "kubectl get pods", ["kubectl get pods"]],
  ["sequence", "a; b && c || d | e & f", ["a", "b", "c", "d", "e", "f"]],
  ["newline", "a\nb", ["a", "b"]],
  ["subshell", "(a; b) && c", ["a", "b", "c"]],
  ["group", "{ a; b; } && c", ["a", "b", "c"]],
  ["a brace in a variable is text", "echo ${HOME}/x", ["echo ${HOME}/x"]],
  ["a brace in a jsonpath is text", "kubectl get pods -o jsonpath='{.items[0].metadata.name}'", ["kubectl get pods -o jsonpath='{.items[0].metadata.name}'"]],
  ["command substitution is its own command", "echo $(kubectl get pods)", ["kubectl get pods", "echo"]],
  ["nested substitution", "echo $(echo $(kubectl get a))", ["kubectl get a", "echo", "echo"]],
  // the substitution is lifted out and a space stands where it was, so the quotes are left around a space
  ["substitution inside double quotes still runs", 'echo "$(kubectl get pods)"', ["kubectl get pods", 'echo " "']],
  ["substitution inside single quotes does not run", "echo '$(kubectl get pods)'", ["echo '$(kubectl get pods)'"]],
  ["backticks", "echo `kubectl get pods`", ["kubectl get pods", "echo"]],
  ["an unclosed backtick runs to the end", "echo `kubectl get pods", ["kubectl get pods", "echo"]],
  ["a separator inside quotes does not split", "echo 'a; b' \"c | d\"", ["echo 'a; b' \"c | d\""]],
  ["an escaped quote does not close a double quote", 'echo "a \\" ; b" ; c', ['echo "a \\" ; b"', "c"]],
  ["an escaped separator does not split", "echo a\\;b", ["echo a\\;b"]],
  ["a backslash is literal in single quotes", "echo 'a\\' ; b", ["echo 'a\\'", "b"]],
  ["an unclosed quote is not a quote", '"; kubectl get rs', ['"', "kubectl get rs"]],
  ["what a wrapper runs in its argument", "bash -c 'a | b'", ["bash -c 'a | b'", "a", "b"]],
  ["a wrapper's double-quoted argument", 'sh -c "x; y"', ['sh -c "x; y"', "x", "y"]],
  ["not a wrapper: its quoted text is data", "echo 'kubectl get pods'", ["echo 'kubectl get pods'"]],
  ["an environment assignment before a wrapper", "FOO=1 bash -c 'kubectl get a'", ["FOO=1 bash -c 'kubectl get a'", "kubectl get a"]],
]

test("commandsIn cuts a line into the commands a shell would run", () => {
  for (const [name, line, expected] of CASES) expect([...commandsIn(line)].sort(), name).toEqual([...expected].sort())
})

test("pathological nesting ends: past the depth limit the rest is one statement, and it does not hang", () => {
  const deep = "$(".repeat(40) + "kubectl get pods" + ")".repeat(40)
  const started = Date.now()
  const all = commandsIn(deep)
  expect(Date.now() - started).toBeLessThan(1000)
  expect(all.length).toBeGreaterThan(0)
  // within the limit the command is still found
  expect(commandsIn("$($($(kubectl get pods)))")).toContain("kubectl get pods")
})

test("what runs a cluster tool: directly, by path, through a wrapper; and what only mentions one", () => {
  for (const s of ["kubectl get a", "/usr/bin/kubectl get a", "sudo kubectl get a", "FOO=1 BAR=2 helm list", "timeout 5 kubectl get a", "xargs kubectl delete pod", "rtk proxy kubectl get a"]) expect(runsClusterTool(s), s).toBe(true)
  for (const s of ["", "   ", "FOO=1", "echo kubectl get a", "grep kubectl notes", "git commit -m kubectl", "ls kubectl-plugins", "which kubectl"]) expect(runsClusterTool(s), s).toBe(false)
})

test("a context named at the very start, in the middle or at the end of a command is a named context; the flag must have a value", () => {
  expect(implicitClusterCommands("--context k kubectl get a")).toEqual([]) // odd, but named
  expect(implicitClusterCommands("kubectl --context k get a")).toEqual([])
  expect(implicitClusterCommands("kubectl get a --context=k")).toEqual([])
  expect(implicitClusterCommands("kubectl get a --kube-context k")).toEqual([])
  expect(implicitClusterCommands("kubectl get a --context")).toEqual(["kubectl get a --context"]) // a flag with no value names nothing
  expect(implicitClusterCommands("kubectl get a --contexts k")).toEqual(["kubectl get a --contexts k"]) // another flag
})

test("the escape hatch is exactly '1', an unreadable current context never blocks, and the list can switch the guard off", () => {
  const prod = () => "prod-sim"
  const pat = [/prod/i]
  const saved = process.env.NAMI_ALLOW_IMPLICIT_CONTEXT
  try {
    for (const value of ["0", "2", "true", "yes", ""]) {
      process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = value
      expect(contextVerdict("kubectl get pods", prod, pat), `value ${JSON.stringify(value)}`).toBeDefined()
    }
    process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = "1"
    expect(contextVerdict("kubectl get pods", prod, pat)).toBeUndefined()
  } finally {
    saved === undefined ? delete process.env.NAMI_ALLOW_IMPLICIT_CONTEXT : (process.env.NAMI_ALLOW_IMPLICIT_CONTEXT = saved)
  }
  expect(contextVerdict("kubectl get pods", () => undefined, pat)).toBeUndefined()
  expect(contextVerdict("kubectl get pods", prod, [])).toBeUndefined()
})
