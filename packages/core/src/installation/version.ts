declare global {
  const NAMI_VERSION: string
  const NAMI_CHANNEL: string
}

export const InstallationVersion = typeof NAMI_VERSION === "string" ? NAMI_VERSION : "local"
export const InstallationChannel = typeof NAMI_CHANNEL === "string" ? NAMI_CHANNEL : "local"
export const InstallationLocal = InstallationChannel === "local"
