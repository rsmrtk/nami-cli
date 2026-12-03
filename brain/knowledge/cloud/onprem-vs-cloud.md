> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# On-prem vs cloud
## Cloud wins when
Demand is spiky or unknown; time-to-market matters; the team is small; managed services replace undifferentiated work; you need many regions quickly.
## On-prem (or colo) wins when
Load is large, steady and predictable (the committed floor); data gravity or egress dominates the bill; regulation or sovereignty requires it; GPU fleets run at high utilisation for years.
## Typical honest finding
Steady baseline on committed/owned capacity plus burst in cloud beats either extreme, but only if the team can run the baseline well. The hidden on-prem costs are people, power, refresh cycles, spares and the opportunity cost of slower change.
## Repatriation checklist
Measure the stable floor over a year; price the full cost of operating it (people included); account for egress and migration; keep the exit path both ways. A decision without those numbers is a preference, not an analysis.
## Hybrid risks
Two sets of tooling and identity; network between them becomes the bottleneck and a single point of failure; consistent policy and observability across both is the real work.
