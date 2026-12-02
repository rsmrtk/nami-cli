interface ImportMetaEnv {
  readonly NAMI_CHANNEL: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module "virtual:nami-server" {
  export namespace Server {
    export const listen: typeof import("../../../nami/dist/types/src/node").Server.listen
    export type Listener = import("../../../nami/dist/types/src/node").Server.Listener
  }
  export namespace Config {
    export const get: typeof import("../../../nami/dist/types/src/node").Config.get
    export type Info = import("../../../nami/dist/types/src/node").Config.Info
  }
  export const bootstrap: typeof import("../../../nami/dist/types/src/node").bootstrap
}
