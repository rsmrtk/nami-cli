---
name: gpu-serving-capacity
description: Use to size and judge GPU inference: throughput, latency, memory, and how many GPUs.
---

# gpu-serving-capacity

## Method
1. Memory first: weights (params x bytes/param after quantisation) + KV cache (2 x layers x kv_heads x head_dim x bytes x tokens x concurrent requests). If it does not fit, nothing else matters.
2. Prefill is compute-bound, decode is memory-bandwidth-bound: size them separately; decode tokens/s per stream ~ bandwidth / bytes read per step.
3. Latency budget: time-to-first-token = queue + prefill; total = TTFT + output tokens / decode rate. Check the p95 target against that sum.
4. GPUs needed = peak token rate / per-GPU throughput / target utilisation (<=0.7 leaves room for queues). Show it with `calc`.
5. Throughput numbers from specs are estimates: mark them, and ask for a benchmark on the real context lengths before committing.
## Never
- Quote tokens/s as a measurement when it came from a formula.
