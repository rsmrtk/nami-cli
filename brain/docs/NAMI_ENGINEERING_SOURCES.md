# NAMI engineering sources: what was studied, how far, and what was taken

The mission asks for a registry of repositories with their licence, version and verification date. This one is deliberately honest about **how deeply** each source was read, because a registry that says "analysed" for a page that was skimmed is the failure it exists to prevent.

Verification levels: **source** = the code was read; **docs** = project documentation read; **summary** = a search summary or a page fetched through a summariser (not read in full); **link** = known and linked, not read.

Date of all entries: 2026-12-04 / 05.

| Source | URL | Licence | Version | Level | Domain | What was extracted | Status |
|---|---|---|---|---|---|---|---|
| morluto/rea (REA, "reverse engineer anything with agents") | https://github.com/morluto/rea | MIT | commit 42c9047 (2026-12-05), package 7.0.0 | **source + docs** (AGENTS.md, `docs/development/tool-design.md` sections on recovery and lifecycle, `src/domain/agentResultBudget.ts`, `analysisErrorClassification.ts`, layout of `src/`) | agent tool design, error model, testing discipline | retry classes, agent result budget, evidence vs unknown, dependency direction, mutation testing, "working control" in tests, additive idempotent config | patterns adopted, see NAMI_REFERENCE_ANALYSIS_REA.md. Not a platform of agents: it is an MCP server for reverse engineering |
| HolmesGPT evaluations | https://holmesgpt.dev/0.36.0/development/evaluations/history/results_20250930_085923/ | (docs) | 0.36.0 results page, 2025-09-30 | **docs** (first 100k characters of 597k read; the fixtures themselves were NOT read) | SRE-agent evaluation | scenario families (init containers, crashing job, pending node selector, historical logs, **logs transparency**), pass rate + time + cost per model | adopted: stands C and D, scenario 43, `evals/report.ts` |
| K8sGPT | https://github.com/k8sgpt-ai/k8sgpt | Apache-2.0 (to verify) | n/a | **summary** (analyzer list from a search result; source not read) | deterministic cluster analysis | the idea of deterministic analyzers per object kind before a model; the default analyzer set (pod, pvc, rs, service, event, ingress, statefulset, deployment, job, cronjob, node, webhooks, configmap) | adopted as `k8s-triage`; webhook and configmap analyzers still to do |
| ITBench (IBM) | https://arxiv.org/abs/2502.05352 | n/a | v1 | **summary** | benchmark design | scenarios from real incidents, grading by entities and reason; 94 scenarios, 11 open | idea adopted in `mentions_groups` |
| OpenRCA | (arXiv) | n/a | n/a | **summary** | benchmark design | the (time, component, reason) triple; grade the final answer on several axes | idea only |
| Incident-Arena | https://arxiv.org/abs/2610.00648 | n/a | n/a | **summary** (abstract only) | benchmark design | functional verification under load, failure kinds (wrong diagnosis, incomplete repair, unsafe regression), reliability across repeated runs | adopted: failure kinds, `RUNS=k` / pass^k |
| A measurement substrate for agentic Kubernetes operations | https://arxiv.org/abs/2605.23058 | n/a | n/a | **summary** (abstract only) | evaluation methodology | an agent-off control, decision rule fixed before looking, sample size for the scorer's noise, separate framework errors from reasoning errors, retrieval of past incidents can be a near neighbour that matches the symptom and not the cause | adopted: control test, runs that died not counted, scenario 47, EVALS.md decision rule |
| k8s.af Kubernetes failure stories | https://k8s.af/ | (collection) | n/a | **summary** (category list) | real incidents | 25 categories; CPU throttling, DNS ndots, admission webhooks, IP exhaustion, node OOM, upgrades... | stand D, `knowledge/sre/public-incident-patterns.md`; the rest is the roadmap |
| danluu/post-mortems | https://github.com/danluu/post-mortems | (collection) | n/a | **link** | real incidents | none yet | candidate source for stands |

## What was not done (and the mission asked for)

- No other repository was mirrored or read at source level: Terraform, Argo CD, Prometheus, OpenTelemetry, Kyverno, Falco, MLflow, vLLM and the rest of the list in the mission are **not** in this registry because they were not studied. Listing them would be decoration.
- No third-party code was copied into NAMI. What was taken are patterns, stated in our own words and implemented independently; where a pattern comes from a source, the file's comment names it.
- Licence of K8sGPT should be verified from the repository before any code-level reuse; none was reused.

## How a source enters the knowledge base

1. Read it to the level the claim needs (source for a code pattern, docs for a convention, summary only for an idea).
2. Write the extracted pattern in NAMI's words in `brain/knowledge/<domain>/*.md` with the "general knowledge, not measured" banner, or as a scenario/stand when it is a failure.
3. Record it here with the level it was read to.
4. A note goes to silver at most; only a person promotes it.
