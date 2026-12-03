---
name: unit-economics
description: Use to turn a bill into a decision: cost per request, per user, per token, per model.
---

# unit-economics

## Method
1. Pick the unit the business already counts (request, order, 1M tokens, active user). Divide spend by it over the SAME window.
2. Compute with `calc`, one named line per step, so the working is checkable.
3. Compare a change as a delta of the unit cost, with the volume held constant, so growth does not hide a regression.
4. State the assumption that the answer stands on (cache hit rate, utilisation) next to the number, with what it becomes if wrong.
## Never
- Compare two figures from different windows or different inclusions (tax, credits, support).
