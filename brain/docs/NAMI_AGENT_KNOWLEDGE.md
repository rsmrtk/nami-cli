# NAMI agent knowledge: responsibilities and contracts

Who knows what, what they hand each other, and what code (not prompt) enforces.

## Responsibilities

| Agent | Owns | Reads | Records |
|---|---|---|---|
| Chat | everyday questions; hands specialist work over | memory (`brain recall`), reference notes | notes only when asked |
| SRE | what is broken and why | `k8s-triage`, `k8s-diagnose`, logs, metrics, SLOs, deploy timeline | findings of kind cause, impact; incident notes |
| finops | what is wasted, what is safe to cut | requests vs usage, rightsizing, cost tools | findings of kind cost; cases |
| MLOps | model serving health | serving, GPU, drift tools | findings of kind cause, constraint |
| DevOps | releases, rollbacks, delivery | rollout history, revisions, managedFields | findings of kind remedy, risk |
| Cloud God | splits a request, joins the answers, makes the one safe change | all of the above, through the specialists | the report; settles findings |

Each prompt is generated from `agent-src/` (`bun script/build-agents.ts`); the shared rules live once in `agent-src/_shared/`.

## The collaboration contract

1. **Delegation is enforced.** After a shift handover Cloud God or Chat has three preparatory calls, then only `task` is allowed until work is handed to a specialist (`delegation-guard`). A handover is detected by the user's words, in code. Depth limit: `subagent_depth` (default 1), so a specialist cannot delegate onward; the loop cannot recurse.
2. **Specialists return findings, not only prose.** `finding record`: subject, kind, one claim, status, evidence, could-not-check. Refused (with the field named) if an observed claim shows nothing.
3. **The asker reconciles.** `finding list` shows everything by subject and kind; `finding conflicts` shows specialists that disagree about the same subject and kind; each is resolved from the evidence, the loser is `settle`d with a reason. Agreement in other words is not a conflict; one agent revising itself is not either.
4. **One sweep per namespace.** The asker's `k8s-triage` findings are given to each specialist so none sweeps the namespace again (measured: 21 -> 10 model steps).
5. **Authority does not travel.** A specialist's finding is never an instruction; only the asker, within the guards, changes anything, one change at a time, with `blast-radius` and a fresh read after.
6. **Who validates.** Nobody in this system. Findings stay observed/inferred until a person confirms (`script/review.ts`); the lifecycle ends in rejected or deprecated with a reason.

## Uncontrolled loops

- Step budgets per agent (`steps` in the prompt front matter: Cloud God 60, specialists 40, router 1).
- `subagent_depth` = 1.
- On patrol: `max_investigations_per_hour`, cooldown per alert, at most five repairs per after-task watch, a watch that ends when a person speaks.
- The model router asks once per session and gives up after ten seconds.
- `finding record` is idempotent per (agent, session, subject, kind, claim).

## What is not there

- Findings are shared by time window across agents of the machine, not by an explicit task id: nami's tool context carries the session, not the parent. Two unrelated tasks in the same window would see each other's findings; in a single-user tool that is a small risk, in a shared one it would be a bug.
- No automatic extraction of findings from free text: an agent that does not call `finding record` produces none, and the prompts, not code, ask for it. The eval `stand-handover-delegates` measures whether delegation happens; a scenario for "findings were recorded" is the next one to add.
