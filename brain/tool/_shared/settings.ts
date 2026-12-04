// Ported from naki-cli (naki/config.py). Env vars only here — box has no
// equivalent of naki's ~/.naki/config.json user-settings file, and these
// observability endpoints are exactly the kind of thing worth setting once
// per machine rather than per invocation.
//
// NAKI_* names are kept exactly as naki-cli used them: this is naki's own
// domain config (which Prometheus/Loki/Kubecost to talk to), unrelated to
// box/nami's own branding, so reusing the name means zero reconfiguration
// for anyone moving from naki-cli to box.
// The same names are also read from ~/.naki/config.json (prometheus_url, loki_url, kubecost_url), the file naki-cli wrote and `setup-data-source` points
// people at: a value set there used to be ignored, and every tool answered "no endpoint configured". An environment variable still wins.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

function fromFile(key: string): string {
  try {
    const value = (JSON.parse(readFileSync(path.join(process.env.NAKI_HOME ?? path.join(homedir(), ".naki"), "config.json"), "utf8")) as Record<string, unknown>)[key]
    return typeof value === "string" ? value.trim() : ""
  } catch {
    return ""
  }
}

export const settings = {
  get prometheusUrl(): string {
    return process.env.NAKI_PROMETHEUS_URL || fromFile("prometheus_url")
  },
  get lokiUrl(): string {
    return process.env.NAKI_LOKI_URL || fromFile("loki_url")
  },
  get kubecostUrl(): string {
    return process.env.NAKI_KUBECOST_URL || fromFile("kubecost_url")
  },
}
