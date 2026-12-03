---
name: cost-anomaly-triage
description: Use when spend jumped or a bill is unexpected: separate a real change from a billing artefact, then find the cause.
---

# cost-anomaly-triage

## Method
1. `cost-anomaly-scan` and `cost-diagnose` (same window vs previous). Read biggest movers, not biggest totals.
2. Is it real usage or accounting? One-off credits, refunds, support fees, annual charges and tax distort the picture (UnblendedCost includes them).
3. Drill by SERVICE -> USAGE_TYPE -> REGION -> account. The usage type usually names the cause (NAT bytes, cross-AZ data, GPU hours, log ingestion).
4. Align the first day of the rise with `deploy-timeline`: a cost spike after a deploy is the same event as the deploy.
5. Quantify with `calc` and state the window. Mark the last 1-2 days as possibly incomplete.
## Never
- Present an estimate as a bill. Round by eye.
