import { AgentV2 } from "@nami/core/agent"
import { AISDK } from "@nami/core/aisdk"
import { Catalog } from "@nami/core/catalog"
import { CommandV2 } from "@nami/core/command"
import { Credential } from "@nami/core/credential"
import { AppNodeBuilder } from "@nami/core/effect/app-node-builder"
import { LayerNodePlatform } from "@nami/core/effect/app-node-platform"
import { LayerNode } from "@nami/core/effect/layer-node"
import { EventV2 } from "@nami/core/event"
import { FileSystem } from "@nami/core/filesystem"
import { FSUtil } from "@nami/core/fs-util"
import { Integration } from "@nami/core/integration"
import { Location } from "@nami/core/location"
import { Npm } from "@nami/core/npm"
import { PluginV2 } from "@nami/core/plugin"
import { Reference } from "@nami/core/reference"
import { SkillV2 } from "@nami/core/skill"
import { Effect, Layer } from "effect"
import { tempLocationLayer } from "../fixture/location"

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: () => Effect.succeed({ directory: "", entrypoint: undefined }),
    install: () => Effect.void,
    which: () => Effect.succeed(undefined),
  }),
)

export const PluginTestLayer = AppNodeBuilder.build(
  LayerNode.group([
    FileSystem.node,
    FSUtil.node,
    Location.node,
    Npm.node,
    Credential.node,
    EventV2.node,
    LayerNodePlatform.httpClient,
    PluginV2.node,
    AgentV2.node,
    AISDK.node,
    Catalog.node,
    CommandV2.node,
    Integration.node,
    Reference.node,
    SkillV2.node,
  ]),
  [
    [Location.node, tempLocationLayer],
    [Npm.node, npmLayer],
  ],
)
