---
name: gitops-delivery
description: Use for delivery with Git as the source of truth: promotion, drift, rollback.
---

# gitops-delivery

## Method
1. The cluster state is derived from Git; manual changes are drift and are reported, then reverted or committed.
2. Environments differ by overlay/values, not by copied manifests. Promote by changing a version reference through review.
3. Progressive delivery for risky services: canary or blue/green with automated analysis on SLO signals and an automatic abort.
4. Rollback = revert the commit. If rollback is not one revert, the delivery design is the problem.
5. Secrets via an external secret store or sealed secrets, never plain in Git.
