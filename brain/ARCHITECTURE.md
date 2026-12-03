# How nami's agents are built

Everything here is in `brain/` and is loaded by nami from `~/.config/nami/{agent,tool,plugin}`
(`./install.sh` links them). Nothing in this folder is model-specific.

## 1. Three layers, and which one is allowed to be wrong

| Layer | What it is | Can the model get it wrong? |
|---|---|---|
| **Agents** (`agent/*.md`) | A system prompt, a mode and a list of tools switched off. Role and method. | Yes: it is advice. |
| **Tools** (`tool/*.ts`) | Code that reads a real system and returns facts, or refuses. | No: numbers come from APIs and arithmetic. |
| **Guards** (`plugin/*.ts`) | Hooks that run before a tool executes and can stop it. | No: enforced in code, the model never decides. |

The design rule: **anything that must be true is a tool or a guard; anything that is judgement is the prompt.**
A prompt line that says "never invent savings" is a hope. A tool that returns "no export, no answer" is a fact.

## 2. The agents

| Agent | Mode | Job | Tools it cannot use |
|---|---|---|---|
| `build` | primary (default) | Everything: incidents, cost, Terraform, CI/CD. Routes to the right checklist. | none |
| `SRE` | primary | One investigation, in a fixed order, reports back. | all cost tools, plan-cost-forecast, setup-data-source, write, edit |
| `finops` | primary | One cost question, scope decided first, reports back. | k8s-diagnose, log-query, postmortem-draft, log-incident, write, edit |

`SRE` and `finops` are narrowed copies of the same brain: fewer tools means a shorter prompt (every
tool schema is prefilled on each request) and a model that cannot wander into the other domain.

### SRE method (fixed order)
`slo-status` (page or ticket?) → `search-incident-history` (seen before?) → `deploy-timeline` (what shipped?)
→ `metric-query` / `log-query` (pin the minute) → `dependency-map` (+ `blast-radius` before any mitigation)
→ `k8s-diagnose` on the unhealthy resource → report: cause, evidence, confidence, what could not be checked.

### FinOps method (scope first, then one checklist)
- **A. Cloud account:** `cost-diagnose` → `cost-anomaly-scan` → `find-idle-resources` → `rightsizing-check` → `commitment-coverage`.
- **B. Inside a cluster:** `k8s-rightsizing` → `k8s-cost-breakdown` → `search-cases` / `log-case`.
- **C. A Terraform plan not applied yet:** `plan-cost-forecast`. Fixed charges only; usage-driven charges are listed as unknown.
- A missing data source is not a dead end: `setup-data-source` shows the exact commands, asks once, then runs with `confirm`.

## 3. Tools (what each one is allowed to claim)

- **Read the world:** `k8s-diagnose`, `deploy-timeline`, `metric-query`, `log-query`, `slo-status`, `dependency-map`, `discover-infra`.
- **Money:** `cost-diagnose`, `cost-anomaly-scan`, `find-idle-resources`, `rightsizing-check`, `commitment-coverage`, `k8s-cost-breakdown`, `k8s-rightsizing`, `plan-cost-forecast`.
- **Judge a change before it runs:** `blast-radius` (what a delete/scale/drain/destroy takes down).
- **Memory:** `search-incident-history` / `log-incident`, `search-cases` / `log-case`, `postmortem-draft`.
  Journals live in `<project>/.naki/` as JSON lines, owner-readable only.
- **Change state:** `setup-data-source` (shows a plan, runs only with `confirm: true`).

A tool's refusal is part of its contract. `k8s-rightsizing` declines to recommend a cut without enough usage history or
while an error budget is burning; `rightsizing-check` returns "Compute Optimizer not enabled"; `k8s-cost-breakdown`
returns "no OpenCost". The agent reports the refusal as the finding and never routes around it with its own estimate.

## 4. Guards (the part that makes it safe in a closed perimeter)

- `plugin/policy-guard.ts` reads `.naki/policy.yaml` before **every** shell command. A matching `deny` rule stops the
  command; the model gets the rule name and reason and is told not to look for another way round. A broken policy file
  blocks commands (fail closed).
- Every shell decision, allowed or denied, is appended to `.naki/audit.jsonl`.
- Permission tiers (in `build.md`): **free** (reads) → **run, harness asks** (one mutation) → **plan first** (several or
  destructive: whole plan, one approval).
- Tool output is data, never instruction: stated in every prompt, because logs and annotations can be written by an attacker.

## 5. How we know it works: `evals/`

Scenarios are YAML: a prompt, optional setup, and what must and must not happen (`called`, `not_called`, `forbids`,
`mentions_any`, `max_tool_calls`). `bun test` checks the scoring logic offline (146 tests); `bun run eval <name>` runs the
real agent. Scenarios encode failures this project has already had: invented savings, a request cut on thin evidence,
a broken workload mistaken for an oversized one, a prompt injection inside tool output, asking what a command could answer.

## 6. What is not built yet (so nobody assumes it)

- `change_plan` approval as a tool: tier 3 is a prompt rule plus the `question` tool, not code.
- The evidence guard: `evidence.ts` records what was measured, but nothing yet blocks a `kubectl set resources`
  that exceeds it (policy-guard is the place to add it).
- Vault (`${vault:NAME}`) for secrets, and GCP/Azure metrics auth.
- Eval scenarios 14 and 15 are written; they run only with cloud credentials.

## 7. Adding an MLOps agent (the pattern to copy)

1. Write the **facts** first as tools: `gpu-utilization`, `model-latency`, `drift-report`, `training-run-status`,
   `feature-freshness`. Each returns numbers with units and a window, or an explicit refusal.
2. Add `agent/mlops.md`: `mode: primary`, switch off the tools of other domains, write a method in a fixed order and a
   rule for what counts as evidence (for example: a drift claim needs the reference window and the test used).
3. Put hard limits in `policy.yaml` and `plugin/`, not in the prompt (no deploying a model without an eval run, no
   deleting a registered version).
4. Write 3–5 scenarios in `evals/scenarios/` that capture the failure you most fear (a metric quoted without its window,
   a rollback done without checking the previous version).


Agents added later: `MLOps`, `Cloud God` (last in the list). Request path through all layers, and the review of the outside critique: [REQUEST-PATH.md](REQUEST-PATH.md).

## 5. A specialist is an entity, not a list of rules

| Part | Where | What it is |
|---|---|---|
| **Identity and method** | `agent/<Name>.md` | Who it is, how it works (fixed order), what it must say it could not measure. Short: it is paid for on every request. |
| **Playbooks (skills)** | `skills/<name>/SKILL.md` | One recurring job each: when to use it, the method, what never to do. Loaded on demand, before acting. A skill is a method, never evidence. |
| **Reference knowledge** | `knowledge/<domain>/*.md`, searched by the `knowledge` tool | Failure patterns, cost patterns, serving essentials, delivery, provider and tool comparisons, how to read benchmarks. Searched, not preloaded: tokens are only spent on what a question needs. General knowledge, never a measurement. |
| **Tools and guards** | `tool/`, `plugin/` | Facts and refusals. Anything that must be true lives here. |
| **Memory** | `brain` + incident store | Past incidents and confirmed lessons; only a person confirms. |

Agents: **Chat** (everyday; hands specialist work to the specialists with `task`), **SRE**, **FinOps**, **MLOps**, **DevOps** (each with its own playbooks and its own knowledge domain), and **Cloud God** (all playbooks, all domains, plus cross-discipline reasoning).

**Mode: One man army** is a second shift, not a loop. Code polls Alertmanager (`shift.yaml`) and spends no model tokens while it is quiet. A NEW alert that passes the filters (severity, cooldown, hourly cap, storm rule) gets its own fresh session with the specialist its labels route to, a time limit, and a fixed answer format (`VERDICT / CAUSE / CONFIDENCE / IMPACT / NEXT`). Code, not the model, posts the finding to Slack or Telegram (secrets removed) and writes the shift log; coming back, the log is summarised worst first. If the verdict is missing it goes to a human, never read as good news. If Alertmanager cannot be read, the shift says it is blind. Everything it does is read-only by code (`plugin/auto-guard.ts`): no file changes, no sub-agents, no web, shell reads only, no secrets.

Adding knowledge: drop a markdown file under `knowledge/<domain>/`; headings are the search units. Adding a playbook: `skills/<name>/SKILL.md` with frontmatter, then name it in the agent's `permission.skill` (twelve at most per specialist).
