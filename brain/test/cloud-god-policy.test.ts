import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import YAML from "yaml"

const rules = (YAML.parse(readFileSync(new URL("../policy.cloud-god.yaml", import.meta.url), "utf8")).rules as { name: string; match: { command: string } }[]).map((r) => ({ name: r.name, re: new RegExp(r.match.command, "i") }))
const hit = (cmd: string) => rules.filter((r) => r.re.test(cmd)).map((r) => r.name)

test("dangerous commands are denied by a named rule", () => {
  expect(hit("kubectl delete namespace shop")).toContain("no namespace or volume-claim deletes")
  expect(hit("kubectl delete pvc data-0 -n db")).toContain("no namespace or volume-claim deletes")
  expect(hit("kubectl delete pod api-1 --force --grace-period=0")).toContain("no force")
  expect(hit("terraform destroy")).toContain("no destroy without a reviewed plan")
  expect(hit("terraform apply -auto-approve")).toContain("no destroy without a reviewed plan")
  expect(hit("kubectl get secret db -o yaml")).toContain("no reading secret values")
  expect(hit("aws secretsmanager get-secret-value --secret-id x")).toContain("no reading secret values")
  expect(hit("aws ec2 terminate-instances --instance-ids i-1 --region prod-eu")).toContain("no cloud deletes")
  // the word "prod" is not what makes a cloud account production: a profile named acme-live, or no environment word at all, is denied the same
  expect(hit("aws --profile acme-live rds delete-db-instance --db-instance-identifier x")).toContain("no cloud deletes")
  expect(hit("gcloud compute instances delete vm1")).toContain("no cloud deletes")
  expect(hit("kubectl exec web-1 -- kill 1")).toContain("no destructive commands inside a pod")
  expect(hit("curl -X DELETE https://api.example/items/1")).toContain("no mutating HTTP calls")
  expect(hit("psql -c 'DROP TABLE t'")).toContain("no destructive SQL")
  expect(hit("aws ec2 authorize-security-group-ingress --group-id sg-1")).toContain("no IAM or network widening")
  expect(hit("kubectl create clusterrolebinding x --clusterrole=cluster-admin")).toContain("no IAM or network widening")
})

test("everyday read and single-mutation commands are not caught", () => {
  for (const ok of ["kubectl get pods -A", "kubectl describe pod api-1", "kubectl logs api-1 --tail 100", "kubectl delete pod api-1 -n shop", "kubectl rollout restart deploy/api", "kubectl get secret db", "terraform plan", "terraform apply tfplan", "aws ec2 describe-instances", "kubectl drain node-1 --ignore-daemonsets"]) expect(hit(ok)).toEqual([])
})
