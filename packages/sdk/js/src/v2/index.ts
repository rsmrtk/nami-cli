export * from "./client.js"
export * from "./server.js"

import { createNamiClient } from "./client.js"
import { createNamiServer } from "./server.js"
import type { ServerOptions } from "./server.js"

export * as data from "./data.js"

export async function createNami(options?: ServerOptions) {
  const server = await createNamiServer({
    ...options,
  })

  const client = createNamiClient({
    baseUrl: server.url,
  })

  return {
    client,
    server,
  }
}
