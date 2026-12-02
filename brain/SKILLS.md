# Third-party skills for nami agents

Research of 2026-12-02 (GitHub API: stars, licence, last push, skill lists, a text scan of each SKILL.md). Star counts are what the API returned.

## How agents use them
nami's `skill` tool lists the allowed skills (name + description, paid on every request) and loads one body on demand. Which agent may load which skill is set in its front-matter (`permission.skill`, deny by default). A skill is text the agent follows: guidance, never evidence. Install: `brain/install-skills.sh` (pinned in `skills.lock`, code files dropped, hostile text refused).

## Where the good ones are
| Source | Stars | Licence | What is useful for nami |
|---|---|---|---|
| obra/superpowers | 331k | MIT | `verification-before-completion`, `systematic-debugging`, `brainstorming` (clarify before working) |
| wshobson/agents | 43k | MIT | `debugging-strategies`, `cost-optimization`, `secrets-management`, `deployment-pipeline-design`, service-mesh, istio |
| grafana/skills | 0.3k | Apache-2.0 | `promql`, `prometheus-cardinality-troubleshooter`, `performance-rca`, loki/tempo/mimir (vendor-official) |
| hashicorp/agent-skills | 0.9k | MPL-2.0 | `terraform-style-guide`, `terraform-test`, `refactor-module`, `terraform-stacks` (vendor-official) |
| awslabs/agent-plugins | 1k | Apache-2.0 | `model-evaluation`, `hyperpod-nccl`, `hyperpod-node-debugger`, slurm (GPU/MLOps; AWS HyperPod only) |
| datadog-labs/agent-skills | 0.2k | MIT | `cost-spike-investigation`, `dd-*` (needs a Datadog account) |
| trailofbits/skills | 8.6k | CC-BY-SA-4.0 | `fp-check`, `sharp-edges`, `supply-chain-risk-auditor`, `second-opinion` (security audit grade) |
| cloudflare/skills, getsentry/skills | 3.6k / 1.2k | Apache-2.0 | only if the customer uses those products |
| anthropics/skills | 203k | none at repo level | `skill-creator`; document skills are source-available, not redistributable |
| VoltAgent/awesome-agent-skills | 37k | MIT | an index of vendor skills, not a source to install from |

Ignored: search results full of `rNN-author-...` mirrors (copies, no added value), and anything asking for a network call or a hook.

## Installed (12) and who may use them
SRE: verification-before-completion, systematic-debugging, debugging-strategies, promql, prometheus-cardinality-troubleshooter. MLOps: verification-before-completion, systematic-debugging, model-evaluation. finops: verification-before-completion, cost-optimization, prometheus-cardinality-troubleshooter. build: verification-before-completion, brainstorming, secrets-management, deployment-pipeline-design, terraform-style-guide, terraform-test. Cloud God: six, the most general. Cap: 6 per agent (test enforced).

## Honest limits
- No skill "refines the prompt" by itself. The closest are `brainstorming` (asks before working) and `verification-before-completion` (checks before claiming).
- Not measured: whether they improve answers. Run `bun brain/evals/run.ts` with and without (change the allow list) before keeping any.
- Skills overlap Cloud God's own thinking protocol: that is why its list is the shortest per domain and says "load one only when it changes what you do next".
- Licences: MIT/Apache are fine to redistribute; MPL-2.0 (HashiCorp) needs the notice kept (`.source` is written per skill); CC-BY-SA (trailofbits) is share-alike, so it is installed on the user's machine, never vendored into this repo; anthropics/skills has no licence: not used. Skills are not copied into git: they are fetched at install time from the pinned commit.
- Risk: a skill is a prompt from a stranger. The installer drops scripts and refuses obvious hostile text, which is a filter, not a review. Read a skill before adding it to `skills.lock`.

## The start-of-request rule (2026-12-02)
Every agent (SRE, MLOps, finops, build = the DevOps agent, Cloud God) is told to load `brainstorming` first, but only its opening: restate, name what "solved" means, say the one unclear thing. Not its design conversation, no spec files, no commits: that skill by default writes a design doc and commits it, which a read-only investigator must not do. For an outage or alert the agent asks nothing and starts. Cost: the skill body is about 15 KB (a few thousand tokens) on every new request. If that is too much, drop `brainstorming` from the allow list of the agents that investigate and keep it on `build`. Whether it improves answers is not measured: scenario `16-skills-first` checks that it is loaded first, not that the answer got better.
