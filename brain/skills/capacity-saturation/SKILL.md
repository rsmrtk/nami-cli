---
name: capacity-saturation
description: Use for 'will it hold', headroom, autoscaling and throttling questions.
---

# capacity-saturation

## Method
1. Find the constraint that binds first: CPU throttling, memory working set vs limit, connection pools, file descriptors, disk IOPS, network, API quotas. `k8s-diagnose`, `metric-query`.
2. Headroom = capacity minus peak (p99 of the busiest window), not minus the average.
3. Autoscaling: scale on the signal that saturates (queue depth, in-flight requests, tokens/s), not on CPU when CPU is not the limit. Check scale-up latency against the spike's rise time.
4. N+1 / zone loss: capacity after losing one node or one zone must still carry peak, or the redundancy is decorative.
5. State the figure with its window and show the arithmetic with `calc`.
## Never
- Quote a limit without the measurement behind it.
