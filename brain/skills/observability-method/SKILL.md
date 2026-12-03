---
name: observability-method
description: Use to decide what to look at and how: RED for services, USE for resources, and how to read a metric without being fooled.
---

# observability-method

## Method
- Services: Rate, Errors, Duration (use percentiles, never the mean). Resources: Utilisation, Saturation, Errors (queue length and throttling reveal saturation before utilisation does).
- Start from the user-facing symptom and walk inward: edge -> service -> dependency -> node. Do not start at the node.
- Compare against a baseline (same hour yesterday / last week). "High" means nothing without one.
- Cardinality: a label with unbounded values (user id, pod hash in a metric name) breaks Prometheus. Say so before adding one.
- Absence is data: a flat zero can be a dead exporter. Check `up` and the scrape age before trusting silence.
- Logs answer "what happened to this request", metrics "how much", traces "where did the time go". Use the one that matches the question.
## Never
- Average latency. Sum of rates across different windows. Conclude from a single data point.
