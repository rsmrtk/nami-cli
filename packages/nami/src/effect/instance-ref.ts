import { Context } from "effect"
import type { InstanceContext } from "@/project/instance-context"
import type { WorkspaceV2 } from "@nami/core/workspace"

export const InstanceRef = Context.Reference<InstanceContext | undefined>("~nami/InstanceRef", {
  defaultValue: () => undefined,
})

export const WorkspaceRef = Context.Reference<WorkspaceV2.ID | undefined>("~nami/WorkspaceRef", {
  defaultValue: () => undefined,
})
