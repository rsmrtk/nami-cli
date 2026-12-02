import { Config } from "effect"

export function truthy(key: string) {
  const value = process.env[key]?.toLowerCase()
  return value === "true" || value === "1"
}

const copy = process.env["NAMI_EXPERIMENTAL_DISABLE_COPY_ON_SELECT"]
const fff = process.env["NAMI_DISABLE_FFF"]

function enabledByExperimental(key: string) {
  return process.env[key] === undefined ? truthy("NAMI_EXPERIMENTAL") : truthy(key)
}

export const Flag = {
  OTEL_EXPORTER_OTLP_ENDPOINT: process.env["OTEL_EXPORTER_OTLP_ENDPOINT"],
  OTEL_EXPORTER_OTLP_HEADERS: process.env["OTEL_EXPORTER_OTLP_HEADERS"],

  NAMI_AUTO_HEAP_SNAPSHOT: truthy("NAMI_AUTO_HEAP_SNAPSHOT"),
  NAMI_GIT_BASH_PATH: process.env["NAMI_GIT_BASH_PATH"],
  NAMI_CONFIG: process.env["NAMI_CONFIG"],
  NAMI_CONFIG_CONTENT: process.env["NAMI_CONFIG_CONTENT"],
  NAMI_DISABLE_AUTOUPDATE: truthy("NAMI_DISABLE_AUTOUPDATE"),
  NAMI_ALWAYS_NOTIFY_UPDATE: truthy("NAMI_ALWAYS_NOTIFY_UPDATE"),
  NAMI_DISABLE_PRUNE: truthy("NAMI_DISABLE_PRUNE"),
  NAMI_DISABLE_TERMINAL_TITLE: truthy("NAMI_DISABLE_TERMINAL_TITLE"),
  NAMI_SHOW_TTFD: truthy("NAMI_SHOW_TTFD"),
  NAMI_DISABLE_AUTOCOMPACT: truthy("NAMI_DISABLE_AUTOCOMPACT"),
  NAMI_DISABLE_MODELS_FETCH: truthy("NAMI_DISABLE_MODELS_FETCH"),
  NAMI_DISABLE_MOUSE: truthy("NAMI_DISABLE_MOUSE"),
  NAMI_FAKE_VCS: process.env["NAMI_FAKE_VCS"],
  NAMI_SERVER_PASSWORD: process.env["NAMI_SERVER_PASSWORD"],
  NAMI_SERVER_USERNAME: process.env["NAMI_SERVER_USERNAME"],
  NAMI_DISABLE_FFF: fff === undefined ? process.platform === "win32" : truthy("NAMI_DISABLE_FFF"),

  // Experimental
  NAMI_EXPERIMENTAL_FILEWATCHER: Config.boolean("NAMI_EXPERIMENTAL_FILEWATCHER").pipe(
    Config.withDefault(false),
  ),
  NAMI_EXPERIMENTAL_DISABLE_FILEWATCHER: Config.boolean("NAMI_EXPERIMENTAL_DISABLE_FILEWATCHER").pipe(
    Config.withDefault(false),
  ),
  NAMI_EXPERIMENTAL_DISABLE_COPY_ON_SELECT:
    copy === undefined ? process.platform === "win32" : truthy("NAMI_EXPERIMENTAL_DISABLE_COPY_ON_SELECT"),
  NAMI_MODELS_URL: process.env["NAMI_MODELS_URL"],
  NAMI_MODELS_PATH: process.env["NAMI_MODELS_PATH"],
  NAMI_DB: process.env["NAMI_DB"],

  NAMI_WORKSPACE_ID: process.env["NAMI_WORKSPACE_ID"],
  NAMI_EXPERIMENTAL_WORKSPACES: enabledByExperimental("NAMI_EXPERIMENTAL_WORKSPACES"),

  // Evaluated at access time (not module load) because tests, the CLI, and
  // external tooling set these env vars at runtime.
  get NAMI_DISABLE_PROJECT_CONFIG() {
    return truthy("NAMI_DISABLE_PROJECT_CONFIG")
  },
  get NAMI_EXPERIMENTAL_REFERENCES() {
    return enabledByExperimental("NAMI_EXPERIMENTAL_REFERENCES")
  },
  get NAMI_TUI_CONFIG() {
    return process.env["NAMI_TUI_CONFIG"]
  },
  get NAMI_CONFIG_DIR() {
    return process.env["NAMI_CONFIG_DIR"]
  },
  get NAMI_PURE() {
    return truthy("NAMI_PURE")
  },
  get NAMI_PERMISSION() {
    return process.env["NAMI_PERMISSION"]
  },
  get NAMI_PLUGIN_META_FILE() {
    return process.env["NAMI_PLUGIN_META_FILE"]
  },
  get NAMI_CLIENT() {
    return process.env["NAMI_CLIENT"] ?? "cli"
  },
}
