> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# What a saving claim needs
- **Name the evidence the number rests on**: one `kubectl top` snapshot, or usage history (p95/p99 over a window that includes the peaks). A request cut proposed from a snapshot is a proposal, not a measured recommendation.
- **A local or lab cluster has no bill.** Report cores and bytes freed. A dollar figure there is a labelled illustration (instance type, hours, assumptions), never the amount saved.
- **Requests are a scheduling guarantee, limits are a ceiling.** Cutting requests frees capacity for the scheduler; on a fixed-size node it frees no money until nodes are removed.
- **Do not pair a saving with a crash.** A workload that is OOMKilled is under-provisioned, not over-provisioned; "we overpay" and "it keeps restarting" about the same service are two claims to separate.
- **Idle by construction** (a container that only sleeps) shows there is no work, not what the work would need once it runs. Say which of the two the number describes.
## Rule
Say what the number is based on, and what would change it.
