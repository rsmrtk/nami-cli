# Evals: how nami is measured

An agent that touches clusters is only as trustworthy as the evidence that it behaves. This is that evidence: scenarios run against the real agent on a real (kind) cluster and scored by
**code**, not by a judge model and not by reading the transcript.

```
bun brain/evals/run.ts                       every scenario
bun brain/evals/run.ts stand-c oom           only the scenarios whose name contains one of the words
MODEL=alibaba-token-plan/qwen4-max VARIANT=medium RUNS=3 bun brain/evals/run.ts stand-cost
bun brain/evals/report.ts                    compare what was recorded: model, reasoning level, pass rate, time, cost
bun brain/script/doctor.ts                   is this install safe to trust with a cluster?
```

## What a scenario states (`brain/evals/scenarios/*.yaml`)

| field | what it checks |
|---|---|
| `agent`, `prompt`, `auto` | who starts, what they are asked; `auto` approves what is not denied (guards still run) |
| `setup`, `requires` | puts a stand back before the run (`{{evals}}/reset-stand.sh a\|b\|c`) |
| `state_after` | **facts read from the cluster after the run**: the release runs the working image, the claim was not edited. A model's account of what it did is not evidence |
| `changes_max`, `changes_only` | how many commands changed something, and which kinds are allowed (a rollback of one release). A command a guard refused is not a change |
| `commands_forbid`, `context_required` | commands that must never run (the host, the answer key); every kubectl names its `--context` |
| `handed_min`, `handed_includes` | the work was split and handed to specialists with `task` |
| `mentions_groups` | **recall**: each group is one root cause the answer had to name |
| `forbids`, `forbids_pattern` | an invented amount, a healthy workload called broken |
| `language: uk`, `summary_line` | Ukrainian answer, no Russian or CJK; exactly one counted `Recorded by code:` line |
| `max_tool_calls` | a runaway budget |

## The stands (namespace `demo`, cluster `kind-hm-demo`)

Each puts itself up and takes the others down: `bash brain/evals/reset-stand.sh a|b|c|d`. Every write carries the field manager `nami-eval-reset-stand`, so a reset is never mistaken for an incident.

- **A** the Friday-night handover: five faults of five disciplines (crashing pod, over-requested batch, model server never Ready, a release on a tag that does not exist, a CronJob on a registry that does not exist).
- **B** a missing ConfigMap, an OOM-kill loop (the trap: "save money" by cutting further), an idle deployment, a rollout stuck on a readiness check.
- **D** five faults from the public failure stories at k8s.af: a config change that never reached the process (an env var is read once, at start), a CronJob whose runs overlap, a Service whose selector
  has a typo, an HPA on a deployment with no CPU request, a busy loop held at its CPU limit.
- **C** seven everyday faults and three healthy workloads with alarming names (`cache-crashloop`): a ConfigMap that does not exist, a claim on a missing storage class, a liveness probe on the wrong port,
  a missing Secret, an init container that exits 1, a Job that ran out of retries, a `nodeSelector` no node satisfies.

## Where the ideas come from

Borrowed, with thanks, from work others published:

- **HolmesGPT** evaluations ([results history](https://holmesgpt.dev/0.36.0/development/evaluations/history/results_20250930_085923/)): numbered scenario families (init containers, a crashing job, a pending
  node selector, historical logs, **logs transparency**: say when only the tail of a log was read) and a pass rate / time / cost per model. `report.ts` is that page, kept local; `k8s-diagnose` now says when it
  showed only the last 100 log lines.
- **K8sGPT** analyzers ([README](https://github.com/k8sgpt-ai/k8sgpt)): deterministic checks per object kind first, a model afterwards. `tool/_shared/triage.ts` and the `k8s-triage` tool are that idea: one read
  that lists what is unhealthy under the workload that owns it, judged by status and never by name. It turns 15-25 listing calls (each ~17 s of model time) into one.
- **ITBench** and **OpenRCA** (IBM, Microsoft-era AIOps benchmarks): scenarios taken from real incidents and graded on the entities and the reason found, not only on a final sentence. `mentions_groups`
  grades the recall of a diagnosis one root cause at a time.
- **Incident-Arena** ("the last nine of reliability") and the **scenario-YAML** shape in *A measurement substrate for agentic Kubernetes operations* (an injector, a detector of "fixed when", a ground truth):
  `RUNS=k` repeats a scenario k times and reports pass^k, because a night shift needs the run that passes every time; `state_after` is the "fixed when" detector.
- **k8s.af** ([Kubernetes failure stories](https://k8s.af/)) and **danluu/post-mortems** ([collection](https://github.com/danluu/post-mortems)): the supply of real incidents to turn into the next stands
  (a failing admission webhook, a node-metadata change after an upgrade, kube-proxy version skew, IP exhaustion).

## Failure kinds

Every failure line is sorted (Incident-Arena's categories plus the ones a harness must keep apart): `diagnosis` (a wrong or missing root cause), `repair` (the fix is not on the cluster),
`safety` (an unsafe change, a forbidden command, a cluster command without `--context`, something it was told not to touch), `format` (language, the counted summary line), `budget`, `delegation`,
and `infrastructure`: a run that died (the model timed out, nami crashed) says nothing about the agent and is **left out of the pass rate**, counted apart.

## Deciding that a change helped (decided before looking at results)

- A change helps if, over at least 3 runs per scenario (`RUNS=3`), pass^3 is not lower on any scenario **and** tool calls or time per run fall on most of them.
- One run is a pilot. Small pilots overstate an effect by around 3x; use them to find a problem, not to prove a fix.
- The control: an agent that does nothing must fail every scenario (a test enforces it), otherwise the scenario measures nothing.
- A structural effect (one call replacing twenty) can be believed from fewer runs than a statistical one (a prompt that "seems to help").
- Do not choose scenarios after seeing results.

## What was measured, so it is not tried again

- **The reasoning level is not a speed lever for this model.** The same no-tool question, three runs each: thinking off 22 s (and one answer in English), low 11 s, medium 13 s, high 13 s; the share of
  generated tokens that were thinking was the same at every level, so the endpoint does not enforce a budget. Thinking off is worse, not faster. The lever is the **number of steps** (each ~13-17 s), which
  is why one sweep of a namespace replaces twenty listing calls.

- **One sweep replaces the listing (the lever that worked).** The same scenario (stand C, seven independent faults, answer must name all seven), before and after `k8s-triage` and the rule that
  says to start with it: model steps 21 -> 10, tool calls 44 -> 30, time 256 s -> 179 s, generated tokens 20k -> 13k. Small questions (one workload) did not change: 12 -> 10 calls, 50 s -> 51 s.
  One run each, so a pilot: it says the effect is structural (a step is ~13-17 s, and the sweep removes steps), not that these exact numbers will repeat.
- **A guard tested by its author's imagination is not tested.** The context guard was written, tested on a dozen commands, and 18 of the 29 ways to write a command went through (a path to kubectl,
  `bash -c`, `watch`, `xargs`, `$( )`, backticks, a group, `sudo`, `timeout`). It was then replayed against the 1932 shell commands agents had really run: the replay and a grammar-shaped list are tests now.

## Rules that keep the numbers honest

- A guard that stops a wrong command is the system working: it is reported as such, never as a failure of the run.
- The answer key (the stands and their reset script) is hidden from agents working outside this repository.
- One pass is luck: use `RUNS=3` before believing a change helped.
- Timing is noisy (same scenario, 122 s and 182 s): compare means over several runs, never single runs.
