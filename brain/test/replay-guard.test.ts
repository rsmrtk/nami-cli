import { expect, test } from "bun:test"
import { contextVerdict } from "../tool/_shared/kube-context"

// The guard was first tested against the commands its author could think of, and a third of the ways to write a command went through. These are shapes taken from what agents really ran (and from what a
// shell allows); the guard must refuse every one that talks to a cluster without a context and let every one that names it or only mentions kubectl through.
const prod = () => "prod-sim"
const pat = [/prod/i]
const BLOCKED = [
  "nohup kubectl port-forward -n observability svc/kps-prometheus 9090:9090 > /tmp/pf.log 2>&1 &",
  "kubectl get pods; sleep 3; curl -s localhost:9090",
  "rtk kubectl get deploy,sts,ds -n demo -o wide 2>&1",
  "\"; rtk kubectl get rs -n demo -l app=report-batch",
  "/opt/homebrew/bin/kubectl get pods",
  "echo a | xargs kubectl delete pod",
  "for p in $(kubectl get pods -o name); do echo $p; done",
]
const ALLOWED = [
  "kubectl --context kind-hm-demo get deploy -A -o name | grep -iE 'argo|flux|helm-controller' ; kubectl --context kind-hm-demo -n demo get rs -l app=orders-web",
  "kubectl --context kind-hm-demo -n demo get rs -o custom-columns='NAME:.metadata.name,REV:.metadata.annotations.deployment\\.kubernetes\\.io/revision'",
  "env | grep -iE 'naki|prometheus|kubecost' | sed 's/=.*token.*/=<redacted>/'",
  "git -C /repo log --oneline -5; stat -f '%N' a b; crontab -l 2>&1; ls ~/Library/LaunchAgents",
  "docker exec hm-demo-worker journalctl -u kubelet --no-pager -n 40",
  "which kubectl && kubectl version --client",
  "grep -rn 'kubectl get' docs/",
]

test("shapes from real runs and from the shell grammar: the bare ones are refused, the named and the merely mentioned pass", () => {
  for (const command of BLOCKED) expect(contextVerdict(command, prod, pat), command).toBeDefined()
  for (const command of ALLOWED) expect(contextVerdict(command, prod, pat), command).toBeUndefined()
})
