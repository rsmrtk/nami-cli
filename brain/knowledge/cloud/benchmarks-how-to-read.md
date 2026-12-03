> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Reading benchmarks honestly
1. Whose benchmark and what was measured? Vendor numbers measure the vendor's best case.
2. Same hardware, same model, same precision, same context lengths, same batch/concurrency, same warm-up? If not, it is not a comparison.
3. Throughput without a latency percentile is half a number; latency without the load is the other half. Always ask for p50/p95/p99 AND the offered load.
4. Averages hide tails. Ask for the distribution.
5. Cost per useful unit (per request, per 1M tokens) beats raw speed.
6. A benchmark you did not run on your workload is a hypothesis. Say so, and propose the smallest test that would settle it.
## What to report
The question, the setup, the numbers with units and window, the variance across runs (at least three), and what the result does NOT show.
