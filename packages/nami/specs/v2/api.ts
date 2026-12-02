// @ts-nocheck

import { Nami } from "@nami/core"
import { ReadTool } from "@nami/core/tools"

const nami = Nami.make({})

nami.tool.add(ReadTool)

nami.tool.add({
  name: "bash",
  schema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The command to run.",
      },
    },
    required: ["command"],
  },
  execute(input, ctx) {},
})

nami.auth.add({
  provider: "openai",
  type: "api",
  value: process.env.OPENAI_API_KEY,
})

nami.agent.add({
  name: "build",
  permissions: [],
  model: {
    id: "gpt-5-5",
    provider: "openai",
    variant: "xhigh",
  },
})

const sessionID = await nami.session.create({
  agent: "build",
})

nami.subscribe((event) => {
  console.log(event)
})

await nami.session.prompt({
  sessionID,
  text: "hey what is up",
})

await nami.session.prompt({
  sessionID,
  text: "what is up with this",
  files: [
    {
      mime: "image/png",
      uri: "data:image/png;base64,xxxx",
    },
  ],
})

await nami.session.wait()

console.log(await nami.session.messages(sessionID))
