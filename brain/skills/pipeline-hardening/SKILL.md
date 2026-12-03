---
name: pipeline-hardening
description: Use to review or build CI/CD: speed, safety, secrets, supply chain.
---

# pipeline-hardening

## Method
1. Secrets: never in the repo or logs; short-lived credentials via OIDC instead of long-lived keys; least-privilege tokens per job.
2. Supply chain: pin actions and images by digest, verify provenance, scan dependencies, protect the default branch and require review.
3. Untrusted input: PR titles, branch names and issue text must never reach a shell unquoted; pull_request_target and self-hosted runners need extra care.
4. Speed: cache dependencies, parallelise independent jobs, fail fast, keep the deploy path short.
5. Every deploy produces an artefact identified by digest and a record of who/what/when.
