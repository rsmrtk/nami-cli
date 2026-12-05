import { expect, test } from "bun:test"
import { isChange, isOpaque } from "../tool/_shared/changes"

// The line under a report says how many commands changed something. A change the counter cannot see makes that line a false proof.
// Every command below was found, by reading the code of the counter, to be invisible to it.
const CHANGES = [
  "aws ec2 terminate-instances --instance-ids i-1",
  "aws --profile lab --region eu-north-1 rds delete-db-instance --db-instance-identifier x --skip-final-snapshot",
  "aws eks delete-cluster --name c",
  "aws s3api put-object --bucket b --key k",
  "aws iam attach-role-policy --role-name r --policy-arn p",
  "gcloud compute instances delete vm1 --zone z",
  "gcloud container clusters resize c --num-nodes 0",
  "az vm delete -n x -g g",
  "eksctl delete cluster --name c",
  "curl -X DELETE https://api.example/items/1",
  "curl --request PUT https://api.example/items/1",
  "curl -s -d 'a=b' https://api.example/x",
  "curl -F file=@a.txt https://api.example/up",
  "wget --post-data=a=b https://api.example/x",
  "kubectl exec web-1 -- kill 1",
  "kubectl exec -n shop web-1 -c app -- pkill -f worker",
  "kubectl exec web-1 -- sh -c 'kill 1'",
  "kubectl exec web-1 -- sh -c 'rm -rf /data'",
  "kubectl exec web-1 -- systemctl restart nginx",
  "oc delete pod web-1",
  "argocd app sync web",
  "argocd app rollback web 3",
  "flux reconcile kustomization apps",
  "flux suspend helmrelease x",
  "gh pr merge 12",
  "gh release create v1",
  "psql -c 'DROP TABLE t'",
  "psql -h db -c \"delete from orders\"",
  "mysql -e 'UPDATE users SET x=1'",
  "redis-cli FLUSHALL",
  "kill 123",
  "sudo systemctl stop nginx",
  "npm install left-pad",
  "pip install requests",
  // the ones that were already counted must stay counted
  "kubectl delete pod x",
  "kubectl rollout restart deploy/x",
  "helm upgrade x y",
  "terraform apply",
  "git push origin main",
  "aws s3 rm s3://b --recursive",
  "kubectl get pods > out.yaml",
  "echo hi | tee file.txt",
]
const READS = [
  "aws ec2 describe-instances",
  "aws sts get-caller-identity",
  "aws --profile lab eks list-clusters --region eu-north-1",
  "aws rds describe-db-instances --query 'DBInstances[].DBInstanceIdentifier'",
  "aws logs filter-log-events --log-group-name /aws/x",
  "aws s3 ls s3://b",
  "gcloud compute instances list",
  "gcloud container clusters describe c",
  "az vm list",
  "curl https://api.example/items",
  "curl -fsSL https://example.com/install.sh",
  "curl -s -o /tmp/x https://example.com",
  "curl -X GET https://api.example/items",
  "wget -qO- https://example.com",
  "kubectl exec web-1 -- cat /etc/hosts",
  "kubectl exec web-1 -- nslookup kubernetes",
  "kubectl exec web-1 -- sh -c 'wget -qO- -T 3 http://svc:80'",
  "kubectl exec web-1 -- ls /data",
  "oc get pods",
  "argocd app get web",
  "argocd app list",
  "flux get kustomizations",
  "gh pr view 12",
  "gh pr list",
  "psql -c 'select 1'",
  "psql -h db -c \"select * from set_table\"",
  "redis-cli get key",
  "grep kill file.log",
  "kubectl logs web-1 | grep kill",
  "kubectl get pods | grep -i delete",
  "echo 'kill the process' | wc -w",
  "bun test ./test",
]
test("every command that changes something is counted, whoever's CLI it is", () => {
  for (const c of CHANGES) expect([c, isChange(c)]).toEqual([c, true])
})
test("reads are not counted as changes (a counter that cries wolf is not believed)", () => {
  for (const c of READS) expect([c, isChange(c)]).toEqual([c, false])
})
test("a script or an interpreter on a file is neither a change nor a read: it is opaque, and said to be", () => {
  for (const c of ["bash ./fix.sh", "python3 repair.py", "./run.sh --now", "sh deploy.sh", "ssh host restart-things", "kubectl exec web-1 -- sh /scripts/fix.sh"]) expect([c, isOpaque(c)]).toEqual([c, true])
  for (const c of ["kubectl get pods", "bash -c 'echo hi'", "kubectl delete pod x", "node -e 'console.log(1)'"]) expect([c, isOpaque(c)]).toEqual([c, false])
})
