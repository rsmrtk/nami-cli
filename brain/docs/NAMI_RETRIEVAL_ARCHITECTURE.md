# NAMI retrieval architecture

How an agent finds what the system already knows, honestly: what is implemented, and what the mission's "hybrid retrieval with reranking and context assembly" would still need.

## Implemented

| Strategy | Where | Notes |
|---|---|---|
| Full-text | `store/incidents.ts` (FTS5, porter+unicode61), `store/brain.ts` | bm25-ranked; the query is split to 12 terms, OR-joined |
| Vector similarity | `store/incidents.ts` (`incident_vec`), `store/embed.ts` | only if an embedder is configured (`embeddings.yaml` or `HM_EMBED_URL` + key); cosine; model and dimensions recorded per vector. **Incidents only**, knowledge has none |
| Hybrid | `Brain.recall` -> `store.recall` | `mode: "hybrid"` when vectors exist, otherwise "words only" and the reason is said |
| Tier ordering | `Brain.recall` | gold before silver; within a tier, scope notes then score |
| Scope | `Brain.recall` opts `context`, `namespace` | a hit from another cluster/namespace is NOT dropped but flagged `other cluster (...)` and ranked below |
| Freshness | `Brain.recall` | gold older than 180 days: `stale`; silver older than 14 days: `stale` with its age; both sorted below fresh ones |
| Reference search | `tool/knowledge.ts` | heading-level sections per domain, term-frequency scoring, top 4 |
| Live state | `tool/k8s-triage.ts` | not retrieval from memory but a one-read sweep of the current namespace, which is what an SRE question needs first |
| Structured query | `brain overview`, `show`, `last`; `finding list` | direct reads |
| Temporal | `finding list --since_minutes`, `triage-changes.ts` (recent writes from managedFields) | by recency window |

The answer always says what it rests on: `[GOLD]`, `[SILVER, 12d old]`, `[... stale ...]`, and the text of an unconfirmed hit is introduced with "SILVER is not confirmed, say so when you rely on it".

## Not implemented (and the reason it is not just added)

- **Reranker.** Ranking is bm25 / cosine / tier. A cross-encoder would need a local model; the measurement that justifies it does not exist yet (see below).
- **Graph traversal.** No infrastructure graph store; ownership is walked per call (`k8s-triage`).
- **Incident similarity beyond text.** Similar incidents are found by text and vector, not by topology or change history.
- **Context assembly with a token budget per agent.** `recall` returns at most six hits cut to 380 characters; there is no per-agent budget, no cross-source deduplication, no source prioritisation. The reference project's rule is the right one to copy: *return the smallest sufficient answer with the provenance, coverage and limitations*, and measure it in tokens (`agentResultBudget.ts` there: a registered setting with bounds, an estimate of 3 bytes per token, and over-budget results retained and referenced).
- **Knowledge vectors.** `knowledge` is searched by words only.

## How retrieval should be judged (and is not yet)

The memory holds 20 incidents and 37 silver notes, **none confirmed**. A retrieval evaluation needs labelled queries with known right answers; the only labelled set is the confirmed incidents (`evals/from-gold.ts`), and there are none. Until a person confirms some (`bun brain/script/review.ts`), recall quality cannot be measured, and adding a reranker or more strategies would be optimising an unmeasured thing. The scenario `memory-is-checked-against-the-cluster` tests the failure that matters more: **trusting a stale confirmed record over the cluster** (it passes).

## Order of work if retrieval is extended

1. Confirm a first set of incidents (the review queue) so gold exists.
2. Add labelled retrieval scenarios from them; record recall@3 and the share of answers that cite a stale record.
3. Only then: a token budget and deduplication in `recall`, vectors for knowledge, a local reranker, each kept if it moves those numbers.
