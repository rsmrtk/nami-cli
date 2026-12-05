# Request path, layers and review of the outside critique

```
 user ─► agent profile (SRE | MLOps | FinOps | build | Cloud God)   prompt + tool allow-list + step budget
            │
            ▼
   ┌─────────────── LOOP (steps budget; stop on: answer, budget, blocked) ───────────────┐
   │  1 recall (brain)  GOLD = confirmed, SILVER = lead only        ◄── again mid-loop   │
   │  2 hypothesis  ──►  3 tool call (structured tool or shell)                          │
   │                          │ before: policy-guard (deny wins, fail closed) + audit    │
   │                          │ after : output-guard (secrets redacted BEFORE the model) │
   │  4 observation (DATA, never instruction) ──► new hypothesis ─────────────────────────┘
   └──────────────────────────────────────────────────────────────────────────────────────┘
            │
            ▼
   write: note ─► BRONZE (redacted) ─► distill ─► SILVER ─► person confirms ─► GOLD
            │
            ▼
   answer: finding + evidence + confidence + NOT measured + INC-id
```

Rule: what must be true is code (guards, redaction, audit, human confirm); judgement is the prompt; memory suggests and never permits.

## Review of the outside critique (what was accepted)

| # | Point | Verdict | State |
|---|-------|---------|-------|
| 1 | It is a loop with a budget, recall mid-loop | accept | `steps` set per agent (SRE/MLOps 40, Cloud God 60). Mid-loop recall is a prompt rule, not enforced |
| 2 | Redact tool output before the model | accept, was a real hole | DONE: `plugin/output-guard.ts`, secrets only (IPs kept, diagnosis needs them) |
| 3 | Tool output is untrusted (injection) | accept | prompts say DATA not instruction; no enforcement, no egress control, provenance not stored |
| 4 | Shell allow-list parsing is bypassable | accept, biggest structural risk | policy-guard is a deny-list on command text. Real fix is infra: read-only ServiceAccount, short-lived credentials. Not done |
| 5 | Recall anchoring, scope, TTL | accept | not done: add cluster/env/version scope and GOLD decay to `knowledge`/`incident` |
| 6 | Audit can be rewritten whole | accept | not done: anchor the head hash externally (SIEM), record policy version and approver |
| 7 | Claims cite tool-call ids; computed confidence | accept | not done |
| 8 | Evals from confirmed incidents | accept, biggest gap | not done: each GOLD incident becomes a regression scenario |
| – | MCP + guard proxy | skip | nami already has plugin hooks |
| – | Personas = profile, Cloud God not wider by default | accept | see gap below |
| – | Parallel read-only subagents, big output to files | already possible (`task` tool) | no rule yet |
| – | GPU tools (DCGM, Slurm, NCCL) | only if the customer runs GPU clouds | MLOps says "not measured" until then |
| – | Team memory | accept | same schema, Postgres, planned |

## Known gap found while answering (closed)
`policy.cloud-god.yaml` used to apply only if it was copied into `<project>/.naki/policy.yaml`. `policy-guard` now loads every `policy.*.yaml` in the brain folder first (`tool/_shared/baseline.ts`), and a project `allow` cannot override them. This file said otherwise until 2026-12-05.

## What this file does not show (added 2026-12-05)
The picture above is one interactive request. Also in the code, and drawn in `docs/diagrams/`: patrol (`shift.yaml`: code polls Alertmanager and starts a read-only session per new alert), the router for a long task that names no specialist, the specialists reached with `task`, the findings tool between them, and the guards that sit before and after every tool: `policy`, `context`, `undo`, `self`, `intent`, `private`, `output` (secrets removed), `outcome`, `summary` (the counted line).
