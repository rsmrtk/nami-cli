---
name: iac-change-review
description: Use before any Terraform/OpenTofu apply: read the plan for risk, not just for syntax.
---

# iac-change-review

## Method
1. Read the plan summary: destroy and replace first. A replace of a stateful resource (database, volume, load balancer with a DNS name) is high risk.
2. Renames and moves show as destroy+create: look for a `moved` block instead.
3. Check blast radius with `blast-radius` and the cost with `plan-cost-forecast` (fixed charges only; usage-driven ones are listed as unknown).
4. State: locks, drift (refresh-only plan), and who else can apply.
5. Verdict: safe / safe with conditions / blocked, with the reason. The apply is a human decision.
## Never
- Approve a plan you did not read. Use -auto-approve.
