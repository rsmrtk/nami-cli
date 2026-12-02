/// <reference path="../markdown.d.ts" />

export * as SkillPlugin from "./skill"

import { define } from "./internal"
import { Effect } from "effect"
import { AbsolutePath } from "../schema"
import { SkillV2 } from "../skill"
import customizeNamiContent from "./skill/customize-nami.md" with { type: "text" }

export const CustomizeNamiContent = customizeNamiContent

export const Plugin = define({
  id: "skill",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.skill.transform((draft) => {
      draft.source(
        SkillV2.EmbeddedSource.make({
          type: "embedded",
          skill: SkillV2.Info.make({
            name: "customize-nami",
            description:
              "Use ONLY when the user is editing or creating nami's own configuration: nami.json, nami.jsonc, files under .nami/, or files under ~/.config/nami/. Also use when creating or fixing nami agents, subagents, commands, skills, plugins, MCP servers, or permission rules. Do not use for the user's own application code, or for any project that is not configuring nami itself.",
            location: AbsolutePath.make("/builtin/customize-nami.md"),
            content: CustomizeNamiContent,
          }),
        }),
      )
    })
  }),
})
