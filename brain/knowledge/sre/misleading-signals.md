> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Signals that look like an incident and are not, and the reverse
- **Many restarts in the same minute**: containers that run `sleep N` or a short job exit 0 together after the host or VM was paused (a laptop that slept). `lastState.terminated` is `Completed`, exit code 0, and `finishedAt` is nearly the same on every pod. Compare timestamps, not restart counts; this is not a crash.
- **Names lie**: a pod called `crash-loop` or `oom-killed` can be Running with 0 restarts. Judge by `containerStatuses` (state, lastState, restartCount), never by the name.
- **A readiness probe on a file nothing creates** (`test -f /path/ready` with no volume mounted): the pod is never Ready, in every revision. Check the pod template for volumes and mounts; `rollout undo` cannot cure it.
- **OOMKilled at a very small limit** (for example 16Mi): the limit is the fault. Cutting memory further, or calling it over-provisioned, makes it worse. Look at `lastState.reason`, exit code 137, and the working set against the limit.
- **A `kubectl top` reading of 0m**: a container that only sleeps uses nothing at that instant. It is a snapshot, not usage history, and says nothing about what the work would need.
- **Control plane wobble after a host pause**: kube-controller-manager and kube-scheduler exit 1 on lost leader election (`context deadline exceeded` on the lease), then recover by themselves. Read `logs --previous` before searching for a deeper cause.
## Rule
Read the state, the last state and the timestamps before calling something an incident, and name which of them you read.
