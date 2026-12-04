# Reference analysis: morluto/rea against NAMI

**What the reference is.** REA is a local-only reverse-engineering tool exposed as a CLI and an MCP server (TypeScript, MIT, package 7.0.0, commit 42c9047). About 5,300 source files under `src/`, 3,300 test files, layered as domain / contracts / ports / application / composition / adapters. It is **not** an agent platform: it has no orchestrator, no delegation, no agent loop. The mission asked to reverse-engineer agent orchestration, planning loops and multi-agent state from it; those questions have **no answer in this repository** and are not invented here. What it does have, in depth, is **tool design, error semantics, evidence handling and test discipline**, which is the half of the mission that applies to NAMI's tools.

## Patterns found, with their source, and what we did

| Pattern | Where in the reference | Problem it solves | Applicable to NAMI? | What we did |
|---|---|---|---|---|
| **Retry class on every failure**: `same_call`, `change_first`, `never`, `unknown_outcome`; the producer must declare it | `src/domain/analysisErrorClassification.ts` (`AnalysisRetryClass`); `docs/development/tool-design.md` "Design recovery around the failure" | a blind retry of a request that may already have taken effect | **yes, most of all for a tool that changes clusters** | `tool/_shared/outcome.ts` + `plugin/outcome-guard.ts`: a change that ends in a timeout or a dropped connection gets a note that forbids the blind retry. Read from text, because the shell tool returns text (the reference makes the error type require it) |
| **Distinguish observation, derivation, inference, unknown; keep evidence provenance** | `AGENTS.md` "Product and Authority"; Evidence and Unknown revision history in `docs/development/tool-design.md` "Own the lifecycle" | claims that look the same but rest on different things | yes | `findings.ts`: observed needs evidence of what was seen, inferred needs what it came from, unknowns go in `could_not_check`; validated only by a person |
| **Agent result budget**: a registered setting with bounds, an estimate of bytes per token, over-budget results retained as referenced Evidence | `src/domain/agentResultBudget.ts` | tokens are the scarce resource of an agent | yes | **not yet**. `k8s-triage` returns a bounded sweep (top-8 reservations, one line for repeated findings) but there is no per-call budget; recorded in the roadmap |
| **Dependencies flow inward**, architecture guards in CI | `AGENTS.md` "Architecture and Cleanup"; `check:fast` "architecture guards" | a core that depends on its users | yes | `test/architecture.test.ts` (core imports nothing above it, plugins reach the core and not a tool, no cycle) |
| **Mutation testing** (Stryker configs) and "verify suspected matches with working controls" | `stryker.config.mjs`, `docs/development/testing.md` "Test design and pruning" | tests that pass without checking | yes | `script/mutate.ts` on the guards: the context guard 61% -> 78%, the sweep 39% -> 63%, two real defects found |
| **Own the lifecycle**: a reset drains earlier work, late results cannot repopulate cleared state, failed cleanup keeps the owner for retry, no silent eviction | "Own the lifecycle" | state corrupted by an operation that outlived its owner | partly | NAMI's `auto.json` is written atomically and the watch has a run counter (`guardRun`) so an older loop cannot act after a newer task; no equivalent for the memory file |
| **Unknown stays unknown**: unresolved identity is not "absent" | `AGENTS.md` | "not found in the inventory" read as "does not exist" | yes | triage says what it did NOT look at; "could not check" is a required section |
| **Additive, idempotent configuration changes with backups** | `AGENTS.md` | an installer that breaks a setup | partly | `install.sh` was not audited for idempotence or backups in this work. Gap: unverified |
| **Validate advertised JSON Schemas; bind handlers to named contracts** | `AGENTS.md` | schema drift between what a client is told and what runs | n/a: nami builds schemas from zod at the source | none |
| **Settings registered with bounds and a launch seed** | `agentResultBudget.ts`, `docs/reference/limits-and-recovery.md` | unbounded knobs | partly | our switches are environment variables documented in SAFETY.md and checked by `doctor`; bounds are not enforced |

## What not to copy

- **Scale.** 8,000 source and test files, a 570 KB changelog, per-provider engines. NAMI is one person's local tool; copying the layering would add ceremony without a requirement.
- **The "get the user's buy-in before adding complexity for a speculative race" rule** is sound for that project and is not a rule for NAMI at night with no user to ask.
- **Its provider-per-format architecture**: irrelevant to kubectl.
- Where the reference is **experimental or fragile** could not be judged without running it, which was not done (third-party code, not executed).

## Gap table: NAMI against the reference

| Area | Reference | NAMI today | Gap | Recommended |
|---|---|---|---|---|
| Failure semantics | every error declares its retry class and recovery | text; `outcome-guard` adds the class for changes | classes are inferred from text, not declared by the producer | declare classes in `brain` tools' errors; keep the text reader for the shell |
| Evidence | typed Evidence with ids, revision history of Unknowns | findings with typed evidence; incidents with events | no revision history of findings (a claim edited in place is not versioned) | add `finding_history` if findings start to be revised |
| Result size | a budget in bytes/tokens, over-budget retained | bounded by design in triage; none generally | no enforcement | a budget in `output-guard` that retains the full output and returns a reference (nami already stores tool output files) |
| State recovery | checkpoint/import bundles, atomic publish with fsync | `auto.json` atomic; memory is SQLite WAL; no checkpoint of an in-flight task (nami's own V2 session core states crash recovery "requires a separate explicit design") | an interrupted autonomous task is not resumable | out of scope here: it is in nami core, `packages/nami/src/session` |
| Testing | mutation, boundary and lifecycle regressions, controls | unit tests, mutation on guards, live evals with a control | mutation covers 9 files, not the memory store or the tools | extend `TESTS` in `script/mutate.ts` |
| Orchestration | none | `task` delegation with a code-enforced handover rule, depth limit 1, step budgets | no explicit state machine for a multi-agent task; findings are shared by time window | a task id passed through `task` metadata |

## Evaluation of the reference's own engineering

Strong: contracts and recovery are treated as part of the product, a refusal must say what to do next, tests are pruned as deliberately as they are added, performance is measured in agent tokens before CPU. Weak or risky (from reading, not running): sheer size makes the rules hard to apply uniformly (the document itself has to say "check sibling paths for the same failure"); the rules are enforced largely by convention and review, which is why they are so long.
