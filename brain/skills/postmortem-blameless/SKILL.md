---
name: postmortem-blameless
description: Use after an incident: turn the recorded timeline into a blameless post-mortem with real follow-ups.
---

# postmortem-blameless

## Method
1. Source: `brain action=postmortem` (built from the recorded timeline). Do not reconstruct from memory.
2. Impact: users, duration, budget burned (numbers from `slo-status`/`metric-query`).
3. Timeline in UTC with the evidence for each step. Detection delay and mitigation delay are separate lines: they have different fixes.
4. Causes: the trigger, the condition that let it matter, and why it was not caught. Ask "why" until the answer is a system, not a person.
5. Follow-ups: each one a to-do (`brain action=todo`) with an owner role and a verifiable done-condition. Prevent, detect, mitigate: at least one of each.
## Never
- Name a person as the cause. Mark a cause confirmed yourself.
