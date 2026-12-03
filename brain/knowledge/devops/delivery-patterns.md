> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Delivery patterns
- **Trunk-based development** with short-lived branches and feature flags beats long-lived branches for most teams.
- **Pipeline as code**, reusable templates, one build artefact promoted through environments (build once, deploy many).
- **Progressive delivery**: canary/blue-green with automated SLO analysis and automatic abort.
- **Rollback first**: keep the previous version deployable; database migrations are backward-compatible (expand/contract).
- **Environment parity**: same manifests, different values; ephemeral preview environments for review.
- **IaC discipline**: remote state with locking, plans reviewed in PRs, policy-as-code (OPA/Conftest) for guardrails, drift detection on a schedule.
- **Secrets**: short-lived credentials, external secret stores, no secrets in logs or images.
- **Supply chain**: pin by digest, SBOM, signed artefacts, scan on build and on schedule.
- **Metrics that matter**: lead time, deploy frequency, change failure rate, time to restore.
