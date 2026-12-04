# NAMI security and privacy

Data boundaries, what stops what, and what is not claimed. The per-threat table with tests is in `../SAFETY.md`; this file is the data-flow view.

## What leaves the machine

| Data | Leaves? | To where | Control |
|---|---|---|---|
| The conversation (prompts, tool outputs the model reads) | **yes, by design** | the model provider chosen (today a cloud token plan; a local Ollama/LM Studio is supported) | `NAMI_PRIVATE_MODE=1` refuses a non-local provider by name; secrets are redacted from tool output before the model sees it (`output-guard`) |
| Embeddings of notes | only if an embedder is configured | `HM_EMBED_URL` / `embeddings.yaml` | private mode: non-local endpoint refused; the environment key (`DASHSCOPE_API_KEY`) is not sent to a non-local server |
| Web content | only through web tools | the internet | private mode refuses the web tools and shell commands that reach a non-local host |
| Memory, findings, results, audit | no | local files in the user's home | not synced anywhere |
| Eval results (`evals/results/`) | no | gitignored: they hold answers about the user's cluster | |

Private mode is a set of **checks at the places data can leave**, not a sandbox: a command written in an interpreter (`python -c`, `node -e`) that opens a socket itself is not recognised. The checks are tested (`test/private-mode.test.ts`), the limit is stated.

## Secrets

- Tool output is redacted before the model sees it, and again when written to memory (`redactSecrets`); the commands the summary line lists are redacted.
- The agent never reads secret stores by design (policy baseline), and no scenario depends on it.
- Redaction is pattern-based: a secret in an unrecognised shape passes. Not claimed otherwise.

## Authority

| Boundary | Enforced by |
|---|---|
| Which cluster a command lands on | `context-guard`: a cluster command must name `--context` while the current context looks like production (reads the command as a shell does: quotes, `bash -c`, `$( )`, wrappers; 1932 real commands replayed) |
| Whether a change may run | `policy-guard` (baseline rules first, fail closed), `auto-guard` (on patrol reads only; after a task only repairs of what that task changed, five at most) |
| Rolling back blind | `undo-guard`: no `rollout undo` before the workload's revisions were read |
| Doing a handover alone | `delegation-guard` |
| Repeating a change that may have happened | `outcome-guard`: the output of a change that ended in a timeout says the outcome is unknown and forbids the blind retry |
| Declaring a finding intentional | `intent-guard`: only a person writes `.naki/intent.yaml` |
| Promoting knowledge | the tool refuses `confirm` without `user_confirmed`; a finding cannot be `validated` by an agent |
| Reading the eval answer key | `eval-guard` outside the repository |

## Isolation

- **Tenant isolation, role-based access, encryption at rest, retention policies, network egress controls beyond private mode: not implemented.** NAMI is a single-user local tool: the database is a file in the user's home with that user's permissions. A multi-user deployment would need these first, and the claim "private deployment" holds only in the sense above (data stays on the machine/network the user controls, subject to the model provider they choose).
- Audit: `~/.naki/audit.jsonl` (one line per policy decision) and the guard events per session (`session-log`, shown in the sidebar).

## Prompt injection

Everything a tool returns is data (said in every agent prompt). The code-level answer is that on patrol an agent cannot change anything whatever it is told, a person-only file declares intent, and findings are claims with evidence rather than instructions. A hostile string can still steer an agent's *words* in a read-only run; what it cannot do is act. Documented, not hidden.

## Recommended deployment for sensitive data

1. `NAMI_PRIVATE_MODE=1`, a local model provider (`NAMI_PRIVATE_PROVIDERS`), no embeddings or a local embedding server.
2. A kubeconfig that can only do what you would let the agent do (the agent runs as you).
3. `bun brain/script/doctor.ts` after every change of environment.
