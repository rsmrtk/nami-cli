---
name: model-rollout-safety
description: Use before changing a model or serving config in production: eval gate, canary, rollback.
---

# model-rollout-safety

## Method
1. Eval gate: the new version is compared with the current one on the same held-out set, with the metric and threshold written down BEFORE the run (`model-evaluation`).
2. Shadow, then canary (1-5% traffic), watching latency percentiles, error rate, and a quality signal, not just infra health.
3. Rollback plan names the previous artefact/version and the exact step, and is rehearsed. `blast-radius` before the rollout.
4. Roll forward only on measured criteria; stop on the first breach. Compatibility: tokenizer, prompt format, output schema, embedding dimension (vectors from different models are not comparable).
## Never
- Roll out all at once. Judge quality by "it looked fine".
