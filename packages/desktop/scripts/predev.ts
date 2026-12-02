import { $ } from "bun"
import { downloadCliToResources } from "./utils"

await $`bun run install-electron`

await $`bun ./scripts/copy-icons.ts ${process.env.NAMI_CHANNEL ?? "dev"}`

await $`cd ../nami && bun script/build-node.ts`
await downloadCliToResources()
