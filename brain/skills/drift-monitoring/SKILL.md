---
name: drift-monitoring
description: Use to detect data and model drift: what to compare, against what, and how to alert.
---

# drift-monitoring

## Method
1. Fix a reference window (training or a known-good period) and a live window. A drift claim without both is not a claim.
2. Inputs: per-feature distribution tests (PSI, KS) with thresholds set from history, not defaults. Outputs: score distribution and, when labels arrive, real accuracy.
3. Distinguish data drift (inputs moved), concept drift (the relationship moved), and pipeline breakage (a feature went null). Check null rates first: it is the usual cause.
4. Alert on sustained change over a window, not on one batch. Link the alert to the retrain decision.
5. If no metric was measured, say "not measured", never "no drift".
## Never
- Report drift without the reference window and the test used.
