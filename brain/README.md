# brain — what makes nami an SRE / FinOps / DevOps agent

An agent that can run `kubectl` against a cluster is only useful if you can trust what it does. This folder is the part of nami that earns that trust: the agents and their method, the tools, the
**guards that are enforced in code, not asked for in a prompt**, a memory that does not pretend, and the evals that measure all of it on a real cluster.

Ported from `naki-cli` and grown since; the `NAKI_*` variable names and `~/.naki/` are kept on purpose (existing setups keep working).

Diagrams of how it all works (open in a browser): [docs/diagrams/index.html](docs/diagrams/index.html): architecture, one request's path, memory and findings, delegation, the eval loop.

## Is this install ready to be trusted?

    bun brain/script/doctor.ts

Checks that the guards are installed and linked to this checkout, that a production context cannot be hit by a command that forgot `--context`, which switches turn a guard off, the memory backlog,
and whether Prometheus and Loki answer. Every line is `ok`, `warn` or `FAIL` with the one thing to do.

## The agents (`agent-src/` -> `agent/`)

`Chat` (everyday, hands specialist work over), `SRE`, `finops`, `MLOps`, `DevOps`, `Cloud God` (all five at once: splits a request and calls the specialists with `task`). Shared paragraphs live once in
`agent-src/_shared/`; `bun script/build-agents.ts` writes `agent/` (a test fails if they differ). A hidden `router` agent places a long task that the TUI's words did not (one question per session, with a toast).

## The guards (`plugin/`), all in code

| Guard | What it refuses or enforces | Switch |
|---|---|---|
| `policy-guard` | every shell command against `.naki/policy.yaml` and the baseline policies; an unreadable policy blocks (fail closed) | |
| `auto-guard` | on patrol (One man army) reads only; after a task, repairs of what that task changed, in its namespaces, at most five | |
| `context-guard` | `kubectl` / `helm` / a cluster tool with no `--context` while the current context looks like production | `NAMI_PROTECTED_CONTEXTS`, `protected_contexts` in `~/.naki/config.json`, `NAMI_ALLOW_IMPLICIT_CONTEXT=1` |
| `undo-guard` | a `rollout undo` before the session has read that deployment's revisions (an undo to an equally broken revision cures nothing) | `NAMI_UNDO_WITHOUT_LOOKING=1` |
| `delegation-guard` | after a shift handover, only `task` once three preparatory calls are used: the work is handed to the specialists | `NAMI_FORCE_DELEGATION=0` |
| `self-guard` | agents cannot write the policy, the audit trail, the protected-context settings, the patrol state, the guards' code or a change plan's approval | `NAMI_GUARD_EDIT=1` (not for plan approval) |
| `plan-guard` | with `NAMI_REQUIRE_PLAN=1` a change runs only if a person approved a plan that contains exactly that command (`change-plan` tool, `script/plan.ts`) | `NAMI_REQUIRE_PLAN` |
| `intent-guard` | agents cannot write or edit `.naki/intent.yaml`, the file where a person declares that something is on purpose (a reason, an owner and an end date are required) | |
| `outcome-guard` | the output of a change that ended in a timeout or a dropped connection says the outcome is unknown and forbids the blind retry | |
| `private-guard` | with `NAMI_PRIVATE_MODE=1`: web tools, shell commands to a non-local host and non-local model providers are refused | `NAMI_PRIVATE_MODE`, `NAMI_PRIVATE_ALLOW_HOSTS`, `NAMI_PRIVATE_PROVIDERS` |
| `eval-guard` | hides the eval stands' answer key from agents working outside this repository | `NAMI_EVAL_AUTHOR=1` |
| `output-guard` | secrets are redacted from everything a tool prints, before the model sees it | |
| `language-guard` | stray Chinese and Russian spelling removed from answers and from what is written to memory | |
| `number-guard` | the answer gets a line from code: how many `calc` and price lookups really happened, and any table whose total does not add up | |
| `summary-guard` | the counted line under a report: calls, reads, records, the commands that really changed something (and what the specialists changed), who it was handed to | |
| `agent-router` | sends a long task that is still on Chat to the specialist a hidden agent names | `NAMI_MODEL_ROUTING=0` |
| `session-log`, `cwd-tracker` | the numbered session books; `cd` that sticks between commands | |

## The tools (`tool/`)

`change-plan` (propose a change for a person to approve), `k8s-triage` (one sweep of a namespace, judged by status and never by name), `finding` (structured findings shared between agents), `k8s-diagnose`, `deploy-timeline`, `metric-query`, `log-query`, `slo-status`, `dependency-map`, `discover-infra`,
`blast-radius`, `k8s-rightsizing`, `k8s-cost-breakdown`, `find-idle-resources`, `cost-diagnose`, `cost-anomaly-scan`, `commitment-coverage`, `plan-cost-forecast`, `aws-price`, `calc`, `knowledge`
(reference notes, searched not loaded), `brain` / `log-case` / `log-incident` / `search-*` / `postmortem-draft` (the memory). Tools that read a cluster take a `context`.

## The memory

Incidents, lessons and follow-ups in a local SQLite file. A note is **silver** until a person confirms it (**gold**); the model cannot confirm. Silver shows its age and is stale after 14 days.
`bun brain/script/review.ts` walks what waits for you (`--list` only prints it).

## Measuring it

See [EVALS.md](EVALS.md): scenarios scored by code on a real cluster, four stands of faults, runs that record time/tokens/cost, `RUNS=k` for pass^k, a report that compares models and reasoning levels.

    bun test ./test                                  fast, no model (all of brain)
    MODEL=alibaba-token-plan/qwen4-max bun brain/evals/run.ts stand-c    slow: the real agent on the cluster
    bun brain/evals/report.ts                        what was recorded

## Install and deploy

```
git clone <repo> && cd <repo> && brain/install.sh         # your machine: bun install, nami launcher, brain linked
brain/deploy.sh ssh user@host                             # EC2 or any node (SSM: ProxyCommand in ~/.ssh/config)
brain/deploy.sh pod namespace/pod                         # a running pod (needs sh and tar)
```

`deploy.sh` streams the git-known files and runs `install.sh` on the target (bun is installed there with `NAMI_INSTALL_BUN=1`). The model key is never copied: on the target run `nami auth login`.
Baseline policies (`policy.*.yaml` in this folder) are loaded by `policy-guard` for every agent, before any project policy; a project `allow` cannot override them.
Regression scenarios from confirmed incidents: `bun brain/evals/from-gold.ts`, then `bun brain/evals/run.ts gold`.
