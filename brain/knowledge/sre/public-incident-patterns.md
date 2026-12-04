> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Failure patterns that public postmortems keep reporting, and the cheapest check for each
Drawn from the categories of the public collection at k8s.af; each line is the shape of the failure and the one read that tells it from its look-alikes.
- **CPU limit throttling**: latency rises while average CPU looks low or sits exactly at the limit. A pod whose `kubectl top` equals its CPU limit is being throttled; the limit, not the load, is the ceiling.
- **A config change that never reached the process**: an environment variable from a ConfigMap or Secret is read once, at container start. The map says the new value and the pod serves the old one until it restarts (`rollout restart`). A mounted file does update, after a delay.
- **Jobs that pile up**: a CronJob with `concurrencyPolicy: Allow` whose run takes longer than its period starts a new job every period while the old ones still run. Count the running jobs per CronJob; `Forbid` or `Replace`, or a longer period, stops the growth.
- **A Service that selects nothing**: pods healthy, endpoints empty. Compare the selector with the pod labels (`kubectl get endpoints`); one wrong letter is enough.
- **An autoscaler with nothing to scale on**: an HPA on CPU utilisation needs a CPU request on the pods; without one the condition reads `FailedGetResourceMetric ... missing request for cpu`.
- **An admission webhook that is down**: with `failurePolicy: Fail` and no backend, every create or update it matches is refused (`failed calling webhook`). Look at `ValidatingWebhookConfiguration` and `MutatingWebhookConfiguration` before blaming the controller that cannot create pods.
- **IP address exhaustion**: pods Pending or nodes that cannot be added while CPU and memory are free; the subnet or the pod range is full.
- **Node-level OOM** versus **container OOMKill**: a container killed at its own limit shows `OOMKilled` in `lastState`; a node under memory pressure evicts pods that have no requests. A pod with no limits is a candidate, not a culprit.
- **Upgrades that change labels or metadata**: a selector that matched on an old node label stops matching after the upgrade, and workloads, routes or schedulers that relied on it silently stop working. Compare selectors with the labels the nodes carry now.
- **DNS**: intermittent 5-second delays or failures that follow the search-domain list (`ndots:5`), conntrack races, or CoreDNS saturation; a name that resolves slowly is not a name that does not resolve.
- **Graceful shutdown**: a handful of 502s at each deploy means the pod stops receiving traffic after it begins to shut down; check the pre-stop delay against how fast the endpoint is removed.
- **Version skew**: kube-proxy or the kubelet at a version the control plane does not support after a staged upgrade; compare the versions node by node.
## Rule
Match the first signal that moved to one of these, then run the one check that separates it from its look-alikes before naming it.
