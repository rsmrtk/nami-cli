> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Known failure patterns and how they show up
- **OOMKilled / CrashLoopBackOff**: exit 137 and a memory working set near the limit; check peak, leaks, and JVM/native overhead. Raising the limit hides a leak.
- **CPU throttling**: latency up with CPU "low" on average; look at throttled periods, not utilisation.
- **DNS**: intermittent 5s delays or NXDOMAIN storms; ndots, conntrack races, CoreDNS saturation.
- **Retry storm / thundering herd**: a brief dependency blip multiplies into overload; look for synchronised retries without jitter or budgets.
- **Connection pool exhaustion**: latency climbs, then errors; database connections, ephemeral ports, file descriptors.
- **Certificate expiry**: sudden TLS errors at a round time; check expiry on every hop including internal CAs.
- **Disk full / inode exhaustion**: logs, images, WAL; kubelet evicts pods under disk pressure.
- **HPA flapping**: scale up/down oscillation from a noisy metric or short stabilisation window.
- **PDB blocking drains**: node drain hangs when a budget allows no disruption.
- **Image pull failures**: registry rate limits, expired pull secrets, missing platform (arm64 vs amd64).
- **etcd / API server latency**: everything slow at once; check etcd fsync, object counts, noisy controllers.
- **Noisy neighbour**: one tenant saturates a shared node or storage; per-pod limits and node pressure signals.
- **Slow leak after deploy**: memory or goroutines grow linearly; compare to the release time.
## Rule
Match the first signal that moved, and prove with a measurement before naming the pattern.
