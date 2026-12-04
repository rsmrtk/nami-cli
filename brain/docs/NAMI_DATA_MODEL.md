# NAMI data model

Everything NAMI persists, where, with what shape, and what its lifecycle is. Column lists are taken from the live schema (`pragma table_info`), not from memory.

## 1. Memory: `~/.local/share/hm/incidents.db` (SQLite, WAL; override with `HM_INCIDENTS_DB` / `HM_DATA_DIR`)

Migrations are versioned (`schema_migration`), each runs once inside a transaction, applied ones are never edited.

| Table | Columns | Lifecycle |
|---|---|---|
| `incident` | id, num, title, status, severity, context, namespace, opened_at, closed_at, opened_by, root_cause, summary, tags, confirmed, confirmed_by, confirmed_at | opened by an agent, `confirmed` only by a person; gold = confirmed with a stated cause |
| `incident_event` | id, incident_id, ts, kind, actor, text, target, detail, audit_hash, session_id | append-only timeline (episodic memory), each with an audit hash |
| `todo` | id, incident_id, text, done, ts | follow-ups for a human |
| `brain_raw` | id, ts, source, ref, session_id, text, processed | **bronze**: what came in, redacted at write; `processed` once distilled |
| `knowledge` | id, tier (silver or gold), title, body, source, ref, text_hash (unique), ts, confirmed_by, confirmed_at | **silver**: distilled, de-duplicated by hash, unconfirmed; **gold**: promoted by a person |
| `incident_fts`, `knowledge_fts` | FTS5, porter + unicode61 | search index over incidents (title, cause, summary, notes) and knowledge (title, body) |
| `incident_vec` | id, incident_id, kind, source, text, text_hash, model, dims, enc, vec, ts | optional embeddings; model and dimensions are recorded per vector, so a change of model is detectable (`incident.index` re-embeds stale ones) |
| `meta` | key, value | the active incident |
| `finding` (added) | id, ts, session_id, agent, subject, kind, claim, status, stated_confidence, evidence (JSON, validated), could_not_check (JSON), superseded_by, note | created lazily by `ensureSchema`; statuses observed, inferred, validated, rejected, deprecated; CHECK constraints on status and kind |

Validation at the boundary: a `finding` is refused with the field named (`findings.ts: parse`), never repaired: an observed claim needs a command, record, file or metric as evidence; an inferred one needs what it came from; an agent cannot write `validated`.

## 2. Session books: `~/.local/share/nami/nami-local.db`

nami's own tables (`session`, `message`, `part`, `session_input`, `todo`, `session_context_epoch`, ...): the conversation as it happened, tool parts with their input and output, token counts and timing per assistant message. This is the source for time and cost accounting.

## 3. Files with their own shape

| File | Shape | Written by | Notes |
|---|---|---|---|
| `~/.local/state/nami/auto.json` | `{ sessions: { id: { since, phase, repair?: { until, namespaces } } } }` | the TUI, atomically (write + rename) | read by `auto-guard` on every tool call; the after-task watch lives here |
| `~/.local/state/nami/shift.jsonl` | one JSON event per line (`start`, `alert`, `storm`, `stop`) | One man army | the shift's log |
| `~/.naki/cases.jsonl`, `~/.naki/audit.jsonl` | cost cases; an audit line per policy decision | brain tools, `policy-guard` | the case ledger is separate from the incident store (a known duplication) |
| `.naki/policy.yaml`, `brain/policy.*.yaml` | policy rules | a person | baseline rules load first and cannot be overridden |
| `.naki/intent.yaml` | `intentional: [{ match, what?, reason, owner, until }]` | **a person only** (`intent-guard`) | entries without reason, owner or an end date are rejected |
| `brain/evals/results/<date>.jsonl` | per run: scenario, model, variant, pass, seconds, calls, usage, failures, categories, commands, answer | `evals/run.ts` | gitignored (it holds answers about your cluster) |
| `brain/knowledge/<domain>/*.md` | headings + bullets, "general knowledge, not measured" banner | maintainers | searched, never loaded whole |

## 4. Identity and relationships

- An incident is identified by `id` (uuid) and a human number (`INC-0007`); its events, to-dos and vectors reference `incident_id`.
- A finding is identified by `F-xxxxxxxx`; evidence of type `finding` or `record` references other ids; `superseded_by` links a deprecated finding to its replacement.
- The infrastructure itself is not stored as a graph: the live cluster is read on demand (`k8s-triage` walks Pod -> ReplicaSet -> Deployment and Pod -> Job -> CronJob), and `dependency-map` reads a YAML map.

## 5. Lifecycle and retention

- Silver ages (stale after 14 days, `HM_SILVER_TTL_DAYS`); gold ages too (flagged stale after 180 days, `HM_GOLD_TTL_DAYS`). Both stay readable.
- Nothing is deleted by the system. `rejected` and `deprecated` findings are kept with a reason and hidden from the default view.
- Retention policy and expiry by deletion are not implemented; the file is the user's to prune.
- Backup is a copy of the SQLite file (WAL checkpointed); there is no built-in export. Not implemented.

## 6. Known gaps

- No `status` column on `knowledge` beyond the tier: rejected and deprecated knowledge cannot be recorded (only findings can). Planned.
- `knowledge` has no vectors, only FTS.
- The case ledger and the incident store are two stores of related facts.
