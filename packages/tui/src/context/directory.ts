import { createMemo } from "solid-js"
import { useProject } from "./project"
import { useSync } from "./sync"
import { abbreviateHome } from "../runtime"
import { useTuiPaths } from "./runtime"
import { useRoute } from "./route"
import { trackedCwd } from "../util/cwd"
import { createSignal, onCleanup } from "solid-js"

export function useDirectory() {
  const project = useProject()
  const sync = useSync()
  const paths = useTuiPaths()
  const route = useRoute()
  // where `cd` has taken the session (brain/plugin/cwd-tracker.ts): the shell moves, so the path shown moves with it
  const [tick, setTick] = createSignal(0)
  const timer = setInterval(() => setTick((n) => n + 1), 700)
  onCleanup(() => clearInterval(timer))
  return createMemo(() => {
    tick()
    const moved = trackedCwd(route.data.type === "session" ? route.data.sessionID : undefined)
    const directory = moved ?? (project.instance.path().directory || paths.cwd)
    const result = abbreviateHome(directory, paths.home)
    if (!moved && sync.data.vcs?.branch) return result + ":" + sync.data.vcs.branch
    return result
  })
}
