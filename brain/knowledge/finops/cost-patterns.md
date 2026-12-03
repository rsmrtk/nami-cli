> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Where cloud money usually goes
- **Idle and orphaned**: unattached volumes, unused IPs, stopped instances with disks, empty load balancers, old snapshots.
- **Data transfer**: cross-AZ and cross-region traffic, NAT gateway per-GB charges, egress to the internet; often invisible until it dominates.
- **Overprovisioned compute**: requests far above use; instance families a generation behind (newer is usually cheaper per unit).
- **Storage tier**: gp2 vs gp3, io volumes sized for peak IOPS, hot storage for cold data; missing lifecycle rules.
- **Logging and metrics**: ingestion volume and high-cardinality metrics are priced per unit; verbose debug logs left on.
- **Commitments**: on-demand for steady load; or commitments larger than the floor (unused commitment).
- **Spot**: large savings for interruptible, checkpointed work; not for latency-critical stateful services.
- **GPU**: idle GPUs and low utilisation dominate ML bills; batching, quantisation and right-sizing save more than discounts.
- **Non-prod**: environments running nights and weekends.
## Method
Find the biggest movers first, attribute to an owner, quantify with `calc`, then decide. Savings must be traceable to the bill.
