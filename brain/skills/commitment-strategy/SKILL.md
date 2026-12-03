---
name: commitment-strategy
description: Use for Savings Plans / Reserved Instances / committed-use questions: what to commit, how much, and when not to.
---

# commitment-strategy

## Method
1. `commitment-coverage`: coverage (share of eligible spend under a commitment) and utilisation (share of the commitment actually used).
2. Commit only the steady floor: the minimum hourly usage over a representative window, not the average. Under-commit; the remainder stays flexible.
3. Utilisation under 100% is money paid for nothing: say how much (`unused commitment`) before recommending more.
4. Prefer flexible instruments (compute Savings Plans) when the instance family may change; instance-specific ones only for a stable, known fleet.
5. Term and payment: shorter term and no upfront cost more per hour but keep options open. State the trade, with `calc`.
## Never
- Recommend a commitment on a workload that may be migrated, shrunk or retired this year.
