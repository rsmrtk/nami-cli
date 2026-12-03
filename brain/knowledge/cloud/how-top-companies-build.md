> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Patterns used by large engineering organisations
Described as patterns, not as claims about any company's current internals: check public engineering write-ups for specifics.
## Cell-based architecture
Split the system into independent cells (a full stack serving a slice of users). A failure or bad deploy hits one cell, not everyone. Routing layer is thin and simple. Limits blast radius by construction.
## Platform teams and paved roads
A small team builds the default path (templates, CI/CD, observability, golden images) so product teams get safe defaults. Deviations are allowed but cost the deviator the support.
## Progressive delivery
Deploy to a small share, compare SLO signals with the baseline automatically, abort on regression. Feature flags separate deploy from release.
## Chaos and game days
Deliberately inject failure (instance, zone, dependency latency) in controlled conditions to prove the redundancy works. An untested failover is an assumption.
## SRE practice
SLOs with error budgets decide the pace of change; blameless post-mortems; toil is measured and capped; on-call is sustainable or it is not on-call.
## Multi-region
Active-passive is simpler and cheaper; active-active gives lower failover time but forces data consistency decisions (conflict resolution, global tables). Choose by the recovery objective, not by prestige.
## Data and cost discipline
Tag everything, attribute cost to owners, automate shutdown of idle environments, and review the top cost lines monthly.
