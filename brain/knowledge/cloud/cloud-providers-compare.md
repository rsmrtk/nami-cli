> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Cloud providers: strengths, weaknesses, trends
## AWS
Widest service catalogue and regions; the most mature ecosystem, hiring pool and third-party tooling. Weaknesses: complexity and sprawl of services, confusing pricing, egress and cross-AZ data charges, IAM learning curve. Trend: custom silicon (Graviton, Trainium/Inferentia), managed Kubernetes (EKS) with Karpenter, Bedrock for hosted models.
## GCP
Strong data and ML platform (BigQuery, TPUs), good Kubernetes heritage (GKE), clean networking model (global VPC), sustained-use and committed-use discounts. Weaknesses: smaller enterprise footprint and service breadth, perceived product-deprecation risk. Trend: AI/data first, Autopilot GKE.
## Azure
Best fit where the organisation already runs Microsoft (Entra ID, Windows, SQL Server, Office); strong enterprise sales and hybrid story (Arc, Azure Local). Weaknesses: uneven service maturity, portal/API inconsistencies, quota friction for GPUs. Trend: OpenAI partnership, hybrid and sovereign cloud.
## How to choose
Start from constraints, not features: data residency, existing identity, team skills, GPU availability in the needed region, egress patterns, and the cost of leaving. Multi-cloud for its own sake multiplies operations cost; justify it by a specific risk (regulation, concentration, a unique service) or do not do it.
## Honest limits
Relative ranking changes by workload and year. Compare on YOUR workload with the pricing calculators and a short benchmark.
