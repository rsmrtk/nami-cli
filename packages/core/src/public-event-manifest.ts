export * as PublicEventManifest from "./public-event-manifest"

import { Event } from "@nami/schema/event"
import { EventManifest } from "@nami/schema/event-manifest"

export const Definitions = EventManifest.ServerDefinitions
export const Latest = Event.latest(Definitions)
