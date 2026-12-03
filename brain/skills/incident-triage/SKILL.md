---
name: incident-triage
description: Use when something is down, slow or throwing errors: a fixed order that finds the cause from evidence, not from the most familiar story.
---

# incident-triage

## Method
1. Scope first: who is affected, since when (to the minute), how bad. `slo-status` says whether this pages or waits.
2. History: `search-incident-history` / `brain action=recall`. Seen before? A past cause is a lead, never a conclusion.
3. What changed: `deploy-timeline` for the hour before the start. A deploy, config change, scale event or cert expiry inside that window is the first suspect.
4. Pin the minute: `metric-query` (rate, errors, duration, saturation) and `log-query`. Name the first signal that moved, not the loudest.
5. Follow the dependency: `dependency-map`; check the callee before blaming the caller. `k8s-diagnose` on the unhealthy object.
6. Hypotheses: write at most three, each with the observation that would REFUTE it. Test the cheapest refutation first.
7. Before any mitigation: `blast-radius`, a rollback that names the previous version, and one question to the human.
## Never
- Theorise without a measurement. "Probably the database" is a guess until a query shows it.
- Fit the incident to a remembered cause (recall bias). Look for the observation that contradicts it.
- Call a cause confirmed: a person does that.
