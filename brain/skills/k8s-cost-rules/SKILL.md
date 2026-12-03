---
name: k8s-cost-rules
description: Use for cost inside a shared Kubernetes cluster: requests, idle capacity, attribution.
---

# k8s-cost-rules

## Method
1. `k8s-cost-breakdown` for who spends; separate `__idle__` (paid, unused) from workloads: idle is a capacity decision, not a team's cost.
2. `k8s-rightsizing`: a request is a scheduling guarantee. Cut only with enough usage history (per workload), no burning budget, and memory judged on its PEAK, not a percentile (OOM is not gradual).
3. Never recommend lowering requests of a workload that is not serving (broken is not oversized) or has OOM-killed.
4. GPU is usually the largest line: look at GPU hours, utilisation and idle GPU before CPU.
5. Savings are quoted in cores/bytes unless OpenCost/Kubecost gives a rate.
## Never
- Invent a price for requests.
