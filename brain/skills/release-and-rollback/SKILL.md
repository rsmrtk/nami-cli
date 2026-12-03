---
name: release-and-rollback
description: Use when planning a release or reacting to a bad one.
---

# release-and-rollback

## Method
1. Before: the previous version is named, the rollback step is written, health and SLO checks that decide go/no-go are defined.
2. During: small steps, one change at a time, watch the SLO signals after each step for a fixed soak time.
3. A bad release: roll back first, diagnose after. Restoring service is not the time to be right about the cause.
4. After: record what shipped and what the signals showed (`brain action=note`), so the next incident can use it.
