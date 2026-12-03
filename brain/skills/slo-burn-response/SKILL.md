---
name: slo-burn-response
description: Use when an error budget is burning or an alert fires: decide page-or-ticket and freeze-or-ship from the budget, not from feeling.
---

# slo-burn-response

## Method
1. `slo-status` for the SLO. Read SLI, budget remaining, and the burn rate over the short AND long window (multi-window).
2. Fast burn (14.4x over 1h and 5m, or 6x over 6h and 30m) = page now. Slow burn (3x over 1d, 1x over 3d) = ticket.
3. Budget exhausted: freeze risky change for that service until it recovers; say that this is the team's own objective, not an opinion.
4. If the SLI cannot be measured, that is itself the finding: an unmeasured SLO gives no permission to ship or to shrink.
5. Find the burn source: which route, region or release moved first (`metric-query` by label).
## Never
- Alert on causes (CPU 80%). Alert on symptoms users feel.
- Treat a ratio above 1 as good news: good/total queries that do not describe the same events are a broken SLI.
