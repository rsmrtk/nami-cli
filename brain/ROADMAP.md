# Roadmap: ideas, where they came from, and what each is worth

Ranked by what it buys per day of work, from what was measured on this project and what other agents and benchmarks have published. "Done" means it is in the code and tested; "measured" means a number exists.

## Done, and what it measured

| Idea | From | Result |
|---|---|---|
| One read that lists what is unhealthy by status, under the owning workload (`k8s-triage`) | K8sGPT analyzers | Seven independent faults: 21 steps -> 10, 44 calls -> 30, 256 s -> 179 s, 20k -> 13k generated tokens (one run each: a pilot, structural) |
| Guards enforced in code, tested against the commands agents really run | this project | 18 of 29 ways to write a command went round the first context guard; 29/29 after; the 1932 real commands replayed |
| Scenarios scored on the cluster's state after the run, repeatable (`RUNS=k`, pass^k), with time/tokens/cost | HolmesGPT, Incident-Arena, the measurement-substrate study | 36 scenarios on four stands; `report.ts` compares model and reasoning level |
| Failure kinds, runs that died not counted against the agent, a control that must fail everything | Incident-Arena, the measurement-substrate study | |
| Logs transparency: say when only the tail of a log was read | HolmesGPT (`logs_transparency` family) | scenario 43; `k8s-diagnose` carries the limit in its output |
| Stale memory ages, and a stale confirmed record is checked against the cluster | the retrieval-compounding study | scenario 47 |
| A declared "this is on purpose" with an owner and an end date | what Chat said it lacked: human context | `intent.ts`, scenarios 48-49 |
| Retry class: a change that may have taken effect is not repeated blind | the reference project (`unknown_outcome`) | `outcome.ts`, `outcome-guard.ts` |
| Structured findings with evidence, conflicts between specialists found by code | the reference project (observation / inference / unknown), mission of cross-agent knowledge | `findings.ts`, `finding` tool, scenario 50 |
| Mutation testing of the guards | the reference project (Stryker) | `script/mutate.ts`; two real defects found |
| Strict private mode | privacy requirement | `private-guard.ts`; unit-tested only |

## Next, in order

1. **A per-call result budget** (the reference project's `agentResultBudget`): a registered limit in tokens, over-budget output retained as a referenced file instead of cut. *Why first:* a step costs ~13-17 s and long outputs are the cheap thing left to shrink.
2. **Webhook and config analyzers** (K8sGPT's default set): a validating or mutating webhook whose service has no endpoints (the Jetstack story: everything it matches is refused), a ConfigMap or Secret that is
   referenced and missing. Needs cluster-scoped reads, so it is an opt-in second call.
3. **Model comparison table.** Run the stand scenarios on two or three other models available on the token plan and publish pass rate, time and cost per model, as HolmesGPT does per release. The data decides
   which model runs the specialists; at ~13-17 s per step the cheapest speed-up left is a faster model, not a lower reasoning level (measured: the endpoint ignores the level).
4. **Pre-read.** When a handover names a cluster and a namespace, run the sweep in code before the model's first step and hand it over as labelled data. Saves the first steps even when the model ignores the rule.
   *Risk:* stale data presented as fresh, and the transcript no longer shows where a fact came from; needs a visible marker and a timestamp.
5. **Alert-fed investigation from a real incident source** (Alertmanager is wired; PagerDuty/Opsgenie are not). The shift is only as good as what wakes it.
6. **A hard spend cap per session**, not only step budgets.
7. **Change plans with approval in the TUI** (naki had `change_plan`): the agent writes what it will change, what it touches and the way back; a person approves once; the guard allows exactly that.

## Stands still to build (from k8s.af and public postmortems)

A failing admission webhook that blocks every create; IP exhaustion (pods Pending with free CPU); kube-proxy version skew after a staged upgrade; a node-label change that breaks a selector after an upgrade; DNS `ndots`
amplification; a PodDisruptionBudget that hangs a drain; SIGTERM/endpoint-removal timing (a few 502s at every deploy).

## Not worth doing (and why)

- **A judge model for scoring.** Deterministic scoring is the point: it is cheap, repeatable and not itself a thing to evaluate.
- **Replaying recorded `kubectl` output instead of a live stand.** Agents word the same question differently every run, so exact-match replay misses most of the time, and a faithful fake `kubectl` is a project of its own.
- **Lower reasoning levels for speed.** Measured: the same no-tool question took 11 s on low, 13 s on medium and high; thinking off was slower (22 s) and answered in English once.
- **A smaller model for routing.** Tried: a local 8B model sent a cost question to Chat and a model-serving question to a non-existent agent. A wrong route is worse than none.
