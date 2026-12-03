> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Tool comparisons (qualitative)
## Metrics and observability
Prometheus + Grafana + Loki/Tempo: open, cheap to run, you own scaling and retention. Managed vendors (Datadog and similar): fast to adopt, rich UX, cost grows with hosts, custom metrics and log volume: watch cardinality and ingestion bills. OpenTelemetry is the neutral way to instrument and keep the option to switch.
## GitOps
Argo CD: strong UI, app-of-apps/ApplicationSets, popular. Flux: lighter, composable controllers, Git-native. Both fine; pick the one your team will operate well.
## Infrastructure as code
Terraform/OpenTofu: dominant, huge provider ecosystem, HCL. Pulumi: general-purpose languages, good for complex logic, smaller community. CDK-style tools: tied to one cloud. Crossplane: Kubernetes-API-native, adds a control-plane to operate.
## Kubernetes autoscaling
Karpenter (just-in-time nodes, flexible instance choice) vs Cluster Autoscaler (node groups, conservative). Karpenter usually packs better and reacts faster; test disruption behaviour for stateful workloads.
## LLM serving
vLLM: strong throughput via continuous batching and paged KV cache, broad model support. TGI: HuggingFace ecosystem fit. Triton: multi-framework serving and ensembles, more setup. TensorRT-LLM: highest NVIDIA-specific performance, more build effort. Benchmark on your own context lengths and batch mix.
## Feature stores, orchestration
Airflow: mature scheduler; Kubeflow/Argo Workflows: Kubernetes-native pipelines; Dagster/Prefect: developer-friendly. Match to team skills.
## Secrets
Cloud secret managers + external-secrets/CSI driver, or Vault for multi-cloud and dynamic secrets. Never plain in Git.
