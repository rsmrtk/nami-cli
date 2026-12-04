# NAMI engineering progress

Written so work can resume after an interruption: what is done, what is in flight, what is blocked, what was decided and why, what to do next. Dates are 2026-12-04/05 (one long working session).

## Phases of the knowledge mission, and where each stands

| Phase | State | Evidence |
|---|---|---|
| 1. Investigate the existing architecture | **done** | NAMI_KNOWLEDGE_ARCHITECTURE.md, NAMI_DATA_MODEL.md (from the live schema) |
| 2. Ecosystem research | **partial, honestly scoped** | NAMI_ENGINEERING_SOURCES.md: 8 sources with the depth each was read to; one read at source level (REA). The long list of technologies in the mission was **not** researched and is not listed as if it were |
| 3. Knowledge model design | **partial** | findings, dataset versions, declared intent added; episodic and semantic memory already existed; procedural (runbooks) and decision memory **not built** |
| 4. Medallion improvements | **partial** | silver ages, review queue, dataset snapshots; no incremental ingestion, no contradiction detection among notes, no `rejected/deprecated` on notes (only on findings) |
| 5. Retrieval | **not extended** | NAMI_RETRIEVAL_ARCHITECTURE.md says why: nothing is confirmed, so quality cannot be measured; the real memory has no vectors at all |
| 6. Cross-agent knowledge | **built, one run of evidence pending** | `finding` tool, prompts, `delegation-guard`; scenario 50 reads the run's own database |
| 7. Engineering intelligence | **partial** | recent changes from managedFields, retry classes; no learning loop from outcomes |
| 8. Dataset versioning and evaluation | **done at a basic level** | `dataset.ts`; evals with failure kinds, controls, mutation testing |
| 9. Security and private deployment | **partial** | private mode (checks, unit-tested); no tenant isolation, RBAC, encryption at rest: stated in the security document |
| 10. Continuous improvement | ongoing | ROADMAP.md |

## Done in this session (all committed and pushed unless noted)

Product behaviour: routing by a model with a toast, forced delegation after a handover, a namespace sweep tool, guards for context / undo / outcome / intent / private mode, compact tool blocks and a subagent strip in the TUI, the selected agent following a routed message, the session epilogue restored, a sidebar line saying what protects a production-looking cluster.

Measurement: scenarios scored on cluster state, four stands of faults (24 scenarios on them), `RUNS=k`, per-run time/tokens/cost, failure kinds, a control that must fail everything, mutation testing, an architecture test, `doctor`.

Memory: review queue, silver ageing, dataset versions, structured findings.

Documents: the nine required ones (this folder), `EVALS.md`, `SAFETY.md`, `ROADMAP.md`, `README.md`.

## Decisions and the reasons

| Decision | Reason |
|---|---|
| Keep the existing medallion store, add tables beside it | it works and its confirmation rule is the point; a rewrite would risk the 20 incidents and 37 notes already there |
| Findings get their own table with CHECK constraints and boundary validation | "no uncontrolled JSON blobs": the evidence JSON is validated field by field before it is stored |
| A model cannot set `validated`, anywhere | model confidence is not correctness; only a person confirms |
| Private mode is checks, not a sandbox, and says so | claiming isolation that is not there is worse than none |
| Retrieval was not extended | without labelled queries any new strategy is optimisation of an unmeasured thing |
| The reference repository was used for engineering patterns only | it is a reverse-engineering MCP server, not an agent platform; orchestration questions have no answer there |
| Scoring tests substance, not vocabulary | four "agent failures" were the scoring's narrow word lists |

## Blockers (genuine)

- **Git over SSH** is refused (`Permission denied (publickey)`) on this machine; pushes use HTTPS through `gh`. Needs the user's key.
- **Nothing in the memory is confirmed**; the review queue needs a person. Until then retrieval cannot be evaluated and `from-gold.ts` produces nothing.
- No cluster other than the local kind one, and one model, were available: results are pilots on one setup.

## Assumptions made (no one to ask)

- Authorization to change the user's data was read as covering additive changes (two new tables in the incident database: `dataset_version`, `dataset_manifest`; `finding` is created lazily). No record was edited or deleted; no note was confirmed.
- The production-looking context (`prod-sim`, a real EKS) was never mutated; every cluster command in evals names `kind-hm-demo`.

## Next actions, in order

1. A person runs `bun brain/script/review.ts` (confirm or drop 17 incidents and 37 notes).
2. Label queries from the confirmed ones; record recall@3 and the share of answers citing a stale record; only then consider a reranker or knowledge vectors.
3. A per-call result budget (the reference project's `agentResultBudget`).
4. Declare retry classes in the `brain` tools' errors instead of reading them from text.
5. `RUNS=3` on the long scenarios; a second model and a second cluster.
6. Webhook and ConfigMap analyzers in the sweep; stands from k8s.af (a failing admission webhook, IP exhaustion, kube-proxy skew).
7. A task id passed through `task` so findings are scoped to one task rather than a time window.
8. Runbook (procedural) and decision memory: only if a scenario shows the lack costs something.
