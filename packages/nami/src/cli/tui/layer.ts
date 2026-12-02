import { run as runTui, type TuiInput } from "@nami/tui"
import { Global } from "@nami/core/global"
import { AppNodeBuilder } from "@nami/core/effect/app-node-builder"
import { Effect } from "effect"

export function run(input: TuiInput) {
  return runTui(input).pipe(Effect.provide(AppNodeBuilder.build(Global.node)))
}
