import { execFile } from "node:child_process"

// The kubectl context of the current tool call. Without it kubectl reads whichever context is current, often another cluster than the one the task names
// (a shift on kind-hm-demo while the shell sits on an EKS cluster). Tool calls run one at a time, so a module variable is enough.
let context = ""
export function useKubectlContext(name?: string) {
  context = (name ?? "").trim()
}
export const CONTEXT_ARG_HELP = "kubectl context (cluster) to read, e.g. 'kind-hm-demo'. Omit it only when the current context is the cluster the task is about."

export function hasKubectl(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("which", ["kubectl"], (error) => resolve(!error))
  })
}

// Ported pattern from naki-cli's various `_kubectl_json`/`run_cli` helpers:
// a read-only `kubectl get ... -o json` call, (data, error) returned rather
// than thrown, with the error trimmed to something a reader can act on.
export function kubectlJson(args: string[], timeoutMs = 45_000): Promise<{ data: any | null; error: string }> {
  return new Promise((resolve) => {
    execFile("kubectl", [...(context ? ["--context", context] : []), ...args, "-o", "json"], { maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs }, (error, stdout, stderr) => {
      if (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          resolve({ data: null, error: "kubectl is not installed" })
          return
        }
        if ((error as any).killed) {
          resolve({ data: null, error: "kubectl timed out" })
          return
        }
        const first = (stderr || "").trim().split("\n")[0] ?? ""
        resolve({ data: null, error: first.slice(0, 140) || `kubectl exit ${(error as any).code ?? "?"}` })
        return
      }
      try {
        resolve({ data: JSON.parse(stdout), error: "" })
      } catch {
        resolve({ data: null, error: "kubectl returned output that isn't JSON" })
      }
    })
  })
}
