import { expect, test } from "bun:test"
import { answerKeyVerdict, insideRepo } from "../tool/_shared/answer-key"

const root = "/Users/x/nami-cli"
const outside = "/Users/x/aws/observability-prod"

test("outside the repository the stand's files cannot be read, listed, searched or run", () => {
  expect(answerKeyVerdict(outside, "read", { filePath: "/Users/x/nami-cli/brain/evals/reset-stand.sh" }, root)).toContain("answer key")
  expect(answerKeyVerdict(outside, "bash", { command: "ls /Users/x/nami-cli/brain/evals; cat multi-agent-stand.yaml" }, root)).toBeDefined()
  expect(answerKeyVerdict(outside, "grep", { pattern: "reset-stand", path: "/Users/x/nami-cli" }, root)).toBeDefined()
  expect(answerKeyVerdict(outside, "glob", { pattern: "**/multi-agent-stand.yaml" }, root)).toBeDefined()
})

test("ordinary work, other tools and a session inside the repository are never touched", () => {
  expect(answerKeyVerdict(outside, "bash", { command: "kubectl --context kind-hm-demo get pods" }, root)).toBeUndefined()
  expect(answerKeyVerdict(outside, "read", { filePath: "/Users/x/aws/observability-prod/main.tf" }, root)).toBeUndefined()
  expect(answerKeyVerdict(outside, "brain", { text: "reset-stand" }, root)).toBeUndefined() // not a file tool
  expect(answerKeyVerdict(root, "read", { filePath: "/Users/x/nami-cli/brain/evals/reset-stand.sh" }, root)).toBeUndefined()
  expect(answerKeyVerdict(`${root}/brain`, "bash", { command: "cat evals/reset-stand.sh" }, root)).toBeUndefined()
  expect(insideRepo("/Users/x/nami-cli-other", root)).toBe(false) // a sibling with the same prefix is not inside
})

test("the author switch", () => {
  process.env.NAMI_EVAL_AUTHOR = "1"
  try {
    expect(answerKeyVerdict(outside, "read", { filePath: "reset-stand.sh" }, root)).toBeUndefined()
  } finally {
    delete process.env.NAMI_EVAL_AUTHOR
  }
})
