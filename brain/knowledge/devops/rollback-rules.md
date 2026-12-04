> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Rolling back safely
- **A rollback is only as good as the revision it returns to.** Compare the pod templates (`kubectl rollout history deploy/X --revision=N`). If the broken part (probe, volumes, command, image) is the same in every revision, `rollout undo` cures nothing and only adds a revision.
- **Look before you undo.** The release may already be healthy because someone fixed it; an undo from the order then repeats or reverses a good state. Read the current image, ready count and rollout status first, and say so when nothing needs rolling back.
- **An undo creates a new revision number.** The healthy revision you returned to is renumbered; the way back is an undo to the broken revision's number (read it from the history before acting).
- **A stuck rollout is not always an outage.** With `maxUnavailable` low and new pods never Ready, the old ReplicaSet keeps serving: the urgency is about the release, not about users.
- **Cached images decide what can start.** When node egress to the registry is broken, only images already on the node (with `IfNotPresent`) start. A rollback target whose image is cached is safe; one that is not may stay in ImagePullBackOff.
- **Who changed an object**: `metadata.managedFields` names the manager (`kubectl`, `kubectl-client-side-apply`, a controller, or a custom `--field-manager`) and the time. Read it before calling an actor unknown; a shell history or a crontab is the wrong place to look first.
## Rule
Change one object, verify the result with a fresh read, and name the exact command back.
