#!/usr/bin/env bun
// A person's side of change plans, run in a terminal inside the project:
//   bun brain/script/plan.ts list                 plans of this project
//   bun brain/script/plan.ts show <id>
//   bun brain/script/plan.ts approve <id> [minutes]   (default 120, at most 1440; asks for the id to be typed back)
//   bun brain/script/plan.ts reject <id>
// approve and reject need a terminal: a shell tool an agent uses has none, and self-guard refuses the command to an agent besides.
import { userInfo } from "node:os"
import { createInterface } from "node:readline/promises"
import { decide, list, load, PlanError, render } from "../tool/_shared/plans"

const root = process.cwd()
const [verb, id, minutes] = process.argv.slice(2)
try {
  if (verb === "list" || !verb) {
    const plans = list(root)
    console.log(plans.length ? plans.map((p) => `${p.id}  ${p.status.padEnd(8)}  ${p.summary.slice(0, 80)}`).join("\n") : "no plans in this project")
  } else if (verb === "show" && id) console.log(render(load(root, id)))
  else if ((verb === "approve" || verb === "reject") && id) {
    if (!process.stdin.isTTY) throw new PlanError(`${verb} needs a person at a terminal: run it yourself, not through a tool`)
    const plan = load(root, id)
    console.log(render(plan))
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const typed = (await rl.question(`\nType the plan id to ${verb} it: `)).trim()
    rl.close()
    if (typed !== plan.id) throw new PlanError("not the same id: nothing was changed")
    const done = decide(root, id, verb === "approve" ? "approved" : "rejected", userInfo().username, minutes ? Number(minutes) : 120)
    console.log(`\n${done.id} ${done.status}${done.expires_at ? `, valid until ${done.expires_at}` : ""}`)
  } else {
    console.error("usage: plan.ts list | show <id> | approve <id> [minutes] | reject <id>")
    process.exit(2)
  }
} catch (error) {
  console.error(error instanceof PlanError ? `refused: ${error.message}` : error)
  process.exit(1)
}
