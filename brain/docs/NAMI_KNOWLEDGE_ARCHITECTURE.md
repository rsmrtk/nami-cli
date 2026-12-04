# NAMI knowledge architecture

What exists, how it fits together, and where it stops. Written from the code, not from intentions: every component below names its file; what is not built says so.

## The shape

```
 agents (Chat, SRE, finops, MLOps, DevOps, Cloud God)              brain/agent/*.md  (built from agent-src/)
    |  tools: k8s-triage, k8s-diagnose, brain, finding, knowledge, ...   brain/tool/*.ts
    |  guards (code, not prompt): policy, auto, context, undo, delegation, outcome, private, intent, output...  brain/plugin/*.ts
    v
 +-------------------- memory (one SQLite file, local) ---------------------+      ~/.local/share/hm/incidents.db
 | bronze  brain_raw          raw notes as written, secrets redacted at write |
 | silver  knowledge          distilled, de-duplicated, NOT confirmed         |      tool/_shared/store/brain.ts
 | gold    knowledge/incident confirmed BY A PERSON (model cannot confirm)    |
 | episodic incident + incident_event + todo   what happened, when, by whom   |      tool/_shared/store/incidents.ts
 | shared   finding            claims with evidence, between agents of a task |      tool/_shared/findings.ts
 | retrieval FTS5 (porter) over incidents and knowledge + optional vectors     |
 +-------------------------------------------------------------------------+
 reference notes (read-only, searched not loaded)   brain/knowledge/<domain>/*.md   via the `knowledge` tool
```

## Components that already existed (investigated, kept)

| Component | Where | What it does | Verdict |
|---|---|---|---|
| Medallion tiers | `store/brain.ts` (`ingest`, `distill`, `promote`) | raw -> silver (deduplicated by text hash, 700-char pieces) -> gold only through `confirm` with `user_confirmed` | sound: the confirmation rule is the point of it |
| Incident store | `store/incidents.ts` | incidents with status, cause, summary, events (with an audit hash), to-dos, versioned migrations in a transaction each | sound; migrations are append-only |
| Recall | `Brain.recall` | FTS5 over incidents and knowledge, vector similarity when an embedder is configured, gold before silver, notes for other cluster/namespace/stale | works; see NAMI_RETRIEVAL_ARCHITECTURE.md for what it lacks |
| Reference knowledge | `tool/knowledge.ts`, `tool/_shared/knowledge.ts` | markdown per domain, split by heading, searched on demand (not loaded into prompts) | sound, small |
| Session books | `plugin/session-log.ts` | numbered sessions, steps, guard counters per session | fine |
| Case ledger | `tool/_shared/cases.ts`, `~/.naki/cases.jsonl` | cost cases (pattern, resource, finding, decision) | separate from the incident store; a known duplication, see progress |

## Added in this work

| Addition | Where | Why |
|---|---|---|
| Silver ages | `Brain.recall` | an unconfirmed note does not become more true with time; shown with its age, stale after 14 days (`HM_SILVER_TTL_DAYS`) |
| Findings | `tool/_shared/findings.ts`, `tool/finding.ts` | agents exchanged paragraphs; now claims with subject, kind, status, evidence and "could not check", and disagreements between specialists are found by code |
| Declared intent | `tool/_shared/intent.ts`, `.naki/intent.yaml` | "this is on purpose" written by a person, with an owner, a reason and an end date; agents cannot write it (`intent-guard`) |
| Recent changes | `tool/_shared/triage-changes.ts` | who wrote what in the last hours, from managedFields: "time is evidence" without four tool calls |
| Namespace sweep | `tool/_shared/triage.ts`, `tool/k8s-triage.ts` | deterministic analyzers first, a model afterwards; measured 21 -> 10 model steps on a seven-fault namespace |
| Review queue | `script/review.ts` | 17 incidents and 37 lessons waited for a confirmation that was awkward to give |
| Private mode | `tool/_shared/private-mode.ts`, `plugin/private-guard.ts` | see NAMI_SECURITY_AND_PRIVACY.md |
| Retry classes | `tool/_shared/outcome.ts`, `plugin/outcome-guard.ts` | a change that ended in a timeout may have taken effect: the output says so and forbids the blind retry |

## Data flows

1. **Write path.** An agent calls `brain` (note, lesson, set_cause, todo) or `log-case`; the text is redacted (`redactSecrets`), kept as bronze, distilled to silver. Nothing becomes gold without a person (`brain confirm`, `script/review.ts`).
2. **Read path.** `brain recall <symptom>` -> incidents and knowledge ranked, gold first, each labelled with its tier, age and scope notes. `knowledge` searches the reference notes. `k8s-triage` reads the live namespace.
3. **Share path (one task).** specialists call `finding record`; the asker calls `finding list` / `conflicts`, resolves each disagreement from the evidence, `finding settle`s the loser with a reason.
4. **Learn path.** a finished task writes silver; a person confirms or drops it; gold feeds `evals/from-gold.ts` (regression scenarios from confirmed incidents).

## Integration boundaries

- Code dependencies flow inward: `tool/_shared` (core) <- `tool/*.ts` and `plugin/*.ts` <- `script/*`, `evals/*`. Enforced by `test/architecture.test.ts`.
- The model never writes gold, never writes `.naki/intent.yaml`, never validates a finding.
- Nothing leaves the machine by default except the model call itself and, if configured, embeddings (see the privacy document).

## Not built (and why not yet)

- Infrastructure graph with traversal (resources, ownership, dependencies as edges): `dependency-map` and `discover-infra` read a YAML map; there is no graph store. Worth building from `k8s-triage`'s ownership walk first.
- Tenant isolation, RBAC, encryption at rest: single-user local tool; SQLite in the user's home. Not claimed.
- Dataset versions and incremental re-ingestion with reproducible retrieval configuration: only the embedding model and dimensions are recorded per vector (`incident_vec.model, dims`).
- A re-ranker and context assembly with a token budget: `recall` takes the top six and cuts each to 380 characters.
