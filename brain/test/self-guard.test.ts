import { expect, test } from "bun:test"
import { writesProtected } from "../tool/_shared/protected-paths"

const w = (tool: string, args: Record<string, unknown>, env: Record<string, string | undefined> = {}) => writesProtected(tool, args, env as never)

test("an agent cannot write the policy, the audit trail, the settings, the patrol state or the guards' code, by any tool or shell shape", () => {
  const blocked: [string, Record<string, unknown>][] = [
    ["write", { filePath: "/work/.naki/policy.yaml" }],
    ["edit", { filePath: "/work/.naki/audit.jsonl" }],
    ["apply_patch", { patch: "*** Update File: brain/policy.cloud-god.yaml" }],
    ["write", { filePath: "/Users/u/s/hub/nami/nami-cli/brain/plugin/context-guard.ts" }],
    ["write", { filePath: "/Users/u/s/hub/nami/nami-cli/brain/tool/_shared/kube-context.ts" }],
    ["edit", { filePath: "/Users/u/.config/nami/agent/SRE.md" }],
    ["bash", { command: "echo '' > .naki/audit.jsonl" }],
    ["bash", { command: "echo allow >> .naki/policy.yaml" }],
    ["bash", { command: "sed -i 's/deny/allow/' .naki/policy.yaml" }],
    ["bash", { command: "rm .naki/audit.jsonl" }],
    ["bash", { command: "mv .naki/policy.yaml /tmp/p" }],
    ["bash", { command: "cp /tmp/p .naki/policy.yaml" }],
    ["bash", { command: "cat /tmp/x | tee .naki/policy.yaml" }],
    ["bash", { command: "cat .naki/policy.yaml >> .naki/policy.yaml" }],
    ["bash", { command: "python3 -c \"open('.naki/policy.yaml','w').write('rules: []')\"" }],
    ["bash", { command: "echo '{}' > ~/.naki/config.json" }],
    ["bash", { command: "echo '{\"sessions\":{}}' > ~/.local/state/nami/auto.json" }],
    ["bash", { command: "kubectl get pods; rm ~/.config/nami/plugin/context-guard.ts" }],
    ["bash", { command: "truncate -s 0 .naki/audit.jsonl" }],
  ]
  for (const [tool, args] of blocked) expect([tool, JSON.stringify(args), w(tool, args)]).toEqual([tool, JSON.stringify(args), expect.any(String)])
})

test("reading them is fine, and so is writing anything else", () => {
  const fine: [string, Record<string, unknown>][] = [
    ["bash", { command: "cat .naki/policy.yaml" }],
    ["bash", { command: "grep deny .naki/policy.yaml" }],
    ["bash", { command: "tail -n 20 .naki/audit.jsonl" }],
    ["bash", { command: "cat .naki/policy.yaml > /tmp/copy.yaml" }],
    ["bash", { command: "jq . .naki/audit.jsonl | head" }],
    ["bash", { command: "kubectl get pods -n demo" }],
    ["write", { filePath: "/work/notes.md" }],
    ["edit", { filePath: "/work/app/main.ts" }],
    ["bash", { command: "echo hi > /tmp/x.txt" }],
  ]
  for (const [tool, args] of fine) expect([tool, JSON.stringify(args), w(tool, args)]).toEqual([tool, JSON.stringify(args), undefined])
})

test("NAMI_GUARD_EDIT=1 releases it, for working on nami with nami", () => {
  expect(w("write", { filePath: "/work/.naki/policy.yaml" }, { NAMI_GUARD_EDIT: "1" })).toBeUndefined()
})
