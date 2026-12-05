# Comparison with Claude Code, Codex CLI and Aider

Date: 2026-12-05. Sources are the public pages named in each row; anything not read from a source is marked **not verified**. This is a comparison of design choices, not a ranking: these tools are general coding agents, nami's `brain/` is a specialised SRE / FinOps / DevOps layer on top of an opencode fork.

## Sources read

- Claude Code: https://code.claude.com/docs/en/overview and /permissions
- Codex CLI: https://github.com/openai/codex (README listing only; its security documentation could not be fetched, so sandbox and approval details are **not verified**)
- Aider: https://aider.chat/docs/repomap.html and /docs/leaderboards/

## What each one is built around

| | Claude Code | Codex CLI | Aider | nami (`brain/`) |
|---|---|---|---|---|
| Centre of gravity | General coding agent on many surfaces (terminal, IDE, desktop, web, CI) | Coding agent that runs locally; Apache-2.0; `codex-rs` and `codex-cli` folders, Bazel/Cargo/pnpm tooling | Pair programming in git: edits applied as commits | Operating a cluster safely: diagnose, cost, repair, hand over between specialists |
| Context about the repo | Reads files on demand; `CLAUDE.md` (and it can read `AGENTS.md`), plus auto memory saved across sessions | not verified | A repo map of key symbols, ranked as a graph of file dependencies, 1k-token default budget (`--map-tokens`), resized dynamically | Context about a *cluster*: `k8s-triage` reads a namespace in one call; memory in SQLite with silver/gold trust |
| Safety model | Tiered permissions: reads free inside the working directory; shell, edits, web asked per rule; modes; allow/deny rules shared in version control; hooks run around actions | not verified (sandbox and approval controls exist; names and defaults not read) | Git as the safety net: every edit is a commit that can be undone | Guards in code, each with a test and a mutation score: wrong cluster, undo without reading history, blind retry, delegation, intent file |
| Extension | MCP, skills, hooks, plugins, subagents, Agent SDK | MCP: not verified | Not an agent platform | Plugins (same API as opencode), agents generated from `agent-src/` |
| Parallel work | Subagents, background agents, scheduled tasks (cloud and desktop), `/loop` | not verified | Single chat | `task` to specialists; Cloud God splits and delegates; shift handover |
| How quality is measured | Not stated on the pages read | Not stated on the pages read | The polyglot leaderboard: 225 Exercism exercises in six languages, pass rate after a second attempt with test feedback, plus cost and well-formed-edit rate | 21 live scenarios on a real cluster, scored by code on the cluster's state afterwards; a control that must fail everything |

## What is better in the others, honestly

1. **Claude Code: reach and ecosystem.** Many surfaces, CI integrations, scheduled cloud tasks, Remote Control. nami is a terminal tool; nothing here replaces that.
2. **Claude Code: permissions as a product.** Rules in version control, modes, a classifier-reviewed mode. nami's guards are stronger on *one* thing (what the command touches) but there is no user-facing rule language beyond `policy.yaml`.
3. **Aider: a compact map of the whole repo.** Graph-ranked, with a token budget. nami has nothing like it for code (it is not a coding agent); the closest idea for nami is a *map of the cluster* (workloads, owners, dependencies), which is on the roadmap as "dependency map", not built as a ranked, budgeted summary.
4. **Aider: a public benchmark with one headline number and its cost.** nami reports pass/fail, time and tokens per scenario but has no cost column filled for all runs and no public comparison across models.
5. **Codex: sandboxing at operating-system level** is the reason for its design, as far as the folder names suggest; **not verified**. nami runs commands as the user and says so in `SAFETY.md`.

## What nami has that these pages do not describe

Stated as "not described on the pages read", not as "they lack it":

- Operating-specific guards (context, undo, outcome, delegation, intent, private) that are enforced in code and mutation-tested.
- Structured findings with evidence and conflicts between agents found by code.
- Scenarios scored on cluster state, with a do-nothing control.
- A memory where only a person can confirm a note.

## What to take from them (ranked)

1. **Result budget and a ranked map**, from Aider's repo map: a budgeted, ranked summary of a cluster (which workloads matter for this question) instead of whole outputs. Fits roadmap item 1.
2. **Permission rules in version control**, from Claude Code: `policy.yaml` already exists; extend it with per-guard allow lists reviewed in pull requests.
3. **A published leaderboard shape**, from Aider: one table of scenarios x models with pass rate, cost and seconds per case (roadmap item 3).
4. **OS-level sandboxing**: read Codex's own documentation first; do not copy a design from folder names.

## Limits of this comparison

Three product pages, one benchmark page. I did not run Codex or Aider, did not read their source, and did not run any of them against the nami stands, so there is no measured comparison of results. A fair one would run the same stand scenarios through each tool with the same model; that is not done.

## Second pass: read from source (Aider and Codex, both Apache-2.0)

Claude Code is proprietary and its terms forbid reverse engineering, so it was not taken apart: only its public documentation and what is visible from outside were used. Aider and Codex were cloned and read (shallow clones, commit at the time of reading).

What the code showed:

- **Codex `execpolicy`**: rules are `prefix_rule(pattern, decision allow|prompt|forbidden, justification, match, not_match)`. The `match` / `not_match` examples are validated when the policy loads, "think of them as unit tests". A `forbidden` rule is meant to carry a recommended alternative in its justification.
- **Codex `guardian`**: an automatic approval review per request; a missing decision means the normal user flow ("no contributor is never an implicit allow"). The same stance as nami's fail closed.
- **Codex `command_canonicalization`**: an approval is remembered per canonical command (wrapper paths and `bash -lc` stripped), and a script that cannot be tokenised is kept as exact text. nami's `commandsIn` solves the same problem for the context guard.
- **Codex `output-truncation`, `head-tail-buffer`**: a result is cut keeping the start and the end, with the omitted size stated. The nami core already does this (2000 lines / 50 KB, the full text saved to a file), so the "result budget" item in ROADMAP is largely covered; what remains is a smaller budget per brain tool, to save model time.
- **Aider `repomap.py`**: files are graph nodes, ranking is personalised PageRank; an identifier mentioned in the chat counts x10, a long snake/kebab/camel identifier x10, a private one x0.1; the map is fitted to a token budget.

Taken into nami now:

1. **Examples inside policy rules**, validated at load (`examples: {match: [...], not_match: [...]}` in `tool/_shared/policy.ts`). A wrong example makes the policy fail to load, which fails closed. All seven baseline rules in `policy.cloud-god.yaml` now carry examples; tests in `test/policy.test.ts`.

Not taken, and why: a second model that approves commands (Codex guardian, Claude Code auto mode) would need its own evaluation to show it is better than the code guards; a ranked cluster map (Aider) is a design, not a copy, and stays on the roadmap with the rule "a workload named in the question first".
