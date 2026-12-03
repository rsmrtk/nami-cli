---
name: training-job-hygiene
description: Use for training and batch ML jobs: reproducibility, checkpointing, cost, failure handling.
---

# training-job-hygiene

## Method
1. Checkpoint on a schedule so Spot reclaim or a crash loses minutes, not hours. Jobs must be idempotent and resumable.
2. Pin data version, code commit, seed and environment; a run that cannot be reproduced cannot be trusted or audited.
3. Watch GPU utilisation and data-loader stalls: low utilisation with a busy CPU is a pipeline problem, not a GPU shortage.
4. Cap cost: max runtime, max retries, auto-stop on divergence (NaN loss).
5. Spot only for checkpointed work; on-demand for the final long run inside a hard window.
