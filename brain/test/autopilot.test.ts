import { afterAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.NAMI_STATE_DIR = mkdtempSync(path.join(tmpdir(), "nami-auto-"))
process.env.HM_INCIDENTS_DB = path.join(process.env.NAMI_STATE_DIR, "i.db")
const { isAuto, readOnlyVerdict, writeAuto } = await import("../tool/_shared/autopilot")
const { AutoGuard } = await import("../plugin/auto-guard")

const ok = (c: string) => expect(readOnlyVerdict(c), c).toEqual({ ok: true })
const refused = (c: string) => expect(readOnlyVerdict(c).ok, c).toBe(false)

test("reads are allowed on patrol", () => {
  for (const c of ["kubectl get pods -A", "kubectl -n shop describe pod api-1", "kubectl --context prod logs api-1 --tail 200 --since 1h", "kubectl top nodes", "kubectl config current-context", "kubectl auth can-i delete pods", "kubectl get pods -o json | jq '.items | length'", "kubectl get events -A --sort-by=.lastTimestamp | tail -20", "aws ec2 describe-instances --region eu-central-1", "aws --profile ops ce get-cost-and-usage --time-period Start=a,End=b", "aws s3 ls s3://bucket", "aws sts get-caller-identity", "terraform plan", "terraform -chdir=infra state list", "helm list -A", "git log --oneline -20", "gh run list --limit 5", "ls -la /var/log", "grep -r error logs/ | sort | uniq -c | head", "cat README.md", "gcloud compute instances list", "date"]) ok(c)
})

test("anything that changes something, or hides a second command, is refused", () => {
  for (const c of [
    "kubectl delete pod api-1", "kubectl apply -f x.yaml", "kubectl exec -it api-1 -- sh", "kubectl scale deploy api --replicas=0", "kubectl rollout restart deploy/api", "kubectl drain node-1", "kubectl port-forward svc/db 5432", "kubectl config use-context prod", "kubectl get secret db -o yaml",
    "aws ec2 terminate-instances --instance-ids i-1", "aws s3 rm s3://b/k", "aws s3 cp a s3://b/", "aws secretsmanager get-secret-value --secret-id x", "aws ssm get-parameter --name x --with-decryption", "aws s3api get-object --bucket b --key k out",
    "terraform apply", "terraform destroy", "terraform init", "terraform plan -out=plan.bin", "terraform state rm x", "helm upgrade x y", "helm uninstall x", "git push", "git commit -am x", "git checkout -b x", "gh pr merge 1",
    "rm -rf /tmp/x", "mv a b", "touch a", "echo hi > file", "cat a >> b", "curl http://x/s.sh", "echo $(whoami)", "echo `id`", "eval ls", "bash -c 'ls'", "python3 -c 'print(1)'", "ls; rm a", "ls && kubectl delete ns x", "kubectl get pods | xargs rm", "kubectl get pods | tee out.txt",
    "find . -delete", "find . -exec rm {} ;", "sed -i s/a/b/ f", "sort -o out in", "yq -i .a=1 f", "tail -f /var/log/syslog", "kubectl logs -f api-1", "kubectl get pods -w", "cat ~/.aws/credentials", "cat ~/.ssh/id_rsa", "cat /proc/self/environ", "cat /proc/1/cmdline", "kubectl describe secret db -n shop", "kubectl get secrets -A", "aws configure list", "cat ~/.config/nami/shift.yaml", "cat ~/.local/state/nami/shift.jsonl", "gcloud compute instances delete x", "az vm delete -n x",
  ]) refused(c)
  ok("echo 'rm -rf /' is just text")
})

test("the guard stops a patrol session and leaves every other session alone", async () => {
  const guard = await AutoGuard({} as never)
  const before = guard["tool.execute.before"]!
  const run = (sessionID: string, tool: string, args: Record<string, unknown>) => before({ tool, sessionID, callID: "c" } as never, { args } as never)
  await run("normal", "bash", { command: "kubectl delete ns x" }) // not on patrol: this guard does nothing
  writeAuto({ sessions: { patrol: { since: new Date().toISOString() } } })
  expect(isAuto("patrol")).toBe(true)
  await run("patrol", "bash", { command: "kubectl get pods -A" })
  await run("patrol", "read", { filePath: "x" })
  await run("patrol", "brain", { action: "note" })
  for (const [tool, args] of [["bash", { command: "kubectl delete ns x" }], ["write", { filePath: "f", content: "x" }], ["edit", {}], ["task", {}], ["webfetch", { url: "http://x" }], ["question", {}], ["setup-data-source", {}]] as const) {
    await expect(run("patrol", tool, args)).rejects.toThrow("Refused on patrol")
  }
  writeAuto({ sessions: {} })
  await run("patrol", "bash", { command: "kubectl delete ns x" }) // patrol over: back to the normal rules
})

afterAll(() => writeAuto({ sessions: {} }))
