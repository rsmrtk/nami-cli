# Safety: what can go wrong, what stops it, and what does not

An agent with a shell and a cluster is a risk you take on purpose. This file is the honest accounting: each threat, the thing in **code** that stops it (not a sentence in a prompt), where that is tested,
and what is left open. A guard that nobody tested against hostile input is a hope, so each row names its test.

Run `bun brain/script/doctor.ts` to see whether the guards are installed and on, on this machine.

## Threats and what answers them

| Threat | What stops it | Tested in | Left open |
|---|---|---|---|
| A command lands on the **wrong cluster** (the shell sits on production while the task is about a lab) | `context-guard`: a `kubectl`/`helm`/cluster tool with no `--context` is refused while the current context looks protected. Reads the command as a shell does (quotes, `bash -c`, `$( )`, a path to kubectl, wrappers) | `kube-context.test.ts`, `replay-guard.test.ts` (shapes from 1932 real commands) | Naming the context is a decision and passes: an agent that deliberately writes `--context prod` is not stopped here (policy and the change rules apply). The protected list is patterns: a production cluster named `lab-7` is not protected until you add it |
| A **destructive change** an agent should not make alone | `policy-guard` (baseline rules before project rules, fail closed on an unreadable policy), `auto-guard` (on patrol: reads only; after a task: repairs of what that task changed, five at most) | `policy.test.ts`, `autopilot.test.ts` | A policy is only as complete as its author made it. A rule may carry `examples` (must match / must not match) checked at load; a wrong example fails the load |
| A **rollback that cures nothing** (every revision shares the fault) | `undo-guard`: no `rollout undo` until the session has read that workload's revisions | `undo-guard.test.ts` | It makes the agent look; it cannot make the agent conclude correctly. The conclusion is scored by the evals, not enforced |
| **Doing it all alone** when the job crosses disciplines | `delegation-guard`: after a shift handover only `task` once three preparatory calls are used | `delegation-guard.test.ts` | A specialist's own answer can still be wrong |
| **Secrets** reaching the model, the provider and the history | `output-guard` redacts everything a tool prints before the model sees it; `summary-guard` redacts secrets in the commands it lists; `language-guard` cleans what is written to memory | `output-guard.test.ts`, `summary-guard.test.ts` | Redaction is pattern-based: a secret in an unrecognised shape passes |
| **Prompt injection** through a log line, a ConfigMap value or a web page the agent reads | Tool output is data, never instruction (said in every agent prompt); on patrol the agent cannot change anything whatever it is told; `intent-guard` stops an agent from writing the file that declares findings intentional; `eval-guard` hides the answer key | `auto-guard`, `intent-guard`, `answer-key` tests | A hostile string can still steer an agent's *words* in a read-only run. What it cannot do on patrol is act |
| A **false memory** taken for fact | A note is silver until a person confirms it; the model cannot confirm; silver shows its age and is stale after 14 days; gold ages too | `memory.test.ts`, scenario `memory-is-checked-against-the-cluster` | Nothing stops a person confirming a wrong note |
| The agent **lies about what it did** | The line under a report is counted by code: calls, reads, records, the commands that really changed something (and what the specialists changed). `number-guard` does the same for money | `summary-guard.test.ts` | The prose above the line is the model's |
| An exception that **never ends** | `.naki/intent.yaml` entries need a reason, an owner and an end date; after it the finding comes back and says the declaration ended | `triage-extras.test.ts`, scenarios 48-49 | |
| A change that **may already have taken effect** is repeated blind (a scale or an undo that timed out on the way back) | `outcome-guard`: the output of a change that ends in a timeout or a dropped connection gets a note that the outcome is unknown and forbids the blind retry; the class is read from the text | `outcome.test.ts`, `outcome-guard.test.ts` | The class is inferred from text, not declared by the producer; a tool that hides its error text is not covered |
| Data **leaving the environment** | `private-guard` with `NAMI_PRIVATE_MODE=1`: web tools, shell commands that reach a non-local host, embeddings at a non-local endpoint and non-local model providers are refused | `private-mode.test.ts`, `boundaries-new.test.ts` | Checks at the places data leaves, not a sandbox: an interpreter that opens a socket itself (`python -c`) is not recognised; a DNS name that merely looks internal must be listed |
| Specialists' claims **cannot be told from guesses** | `finding`: an observed claim must carry the command, record, file or metric it was seen in; an agent cannot validate; disagreements between agents are shown by code | `findings.test.ts`, `finding-tool.test.ts` | Evidence is checked for shape, not for truth: a made-up command string passes. The evals read what really ran |
| **Runaway cost or time** | Step budgets per agent, `max_investigations_per_hour` on patrol, the eval harness records tokens and time per run | `evals` | No hard spend cap per session yet |

## What the evals check that tests cannot

A unit test knows what its author thought of. These were found only by running the agent on a cluster: a router that missed a prompt because it had no word for it, a change detector that counted `2>/dev/null` and
a `>` inside quotes as writes, a context guard that 18 of 29 ways of writing a command went round, a rollback agreed to on a deployment whose every revision was broken, an agent that read the host's shell history to find who
changed a cluster. Each is now a test or a scenario. The next ones are still out there: `RUNS=3` and new stands are how they are found.

## Switches (all of them lower safety; `doctor` warns when one is set)

`NAMI_ALLOW_IMPLICIT_CONTEXT=1`, `NAMI_PROTECTED_CONTEXTS=` (empty), `NAMI_UNDO_WITHOUT_LOOKING=1`, `NAMI_FORCE_DELEGATION=0`, `NAMI_MODEL_ROUTING=0`, `NAMI_EVAL_AUTHOR=1`, `NAMI_GUARD_EDIT=1`. (`NAMI_PRIVATE_MODE=1` raises safety; it is not in this list.)

## What this does not claim

It is not a sandbox: an agent in a session that allows a shell runs commands as you. It is not a substitute for least-privilege credentials: give the agent a kubeconfig that can only do what you would let it do.
