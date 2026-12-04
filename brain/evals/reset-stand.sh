#!/usr/bin/env bash
# Puts the "Friday-night handover" stand back to its broken state, so an eval starts from the same place every time.
# Only touches namespace demo in kind-hm-demo. Safe to run repeatedly.
set -euo pipefail
ctx=kind-hm-demo
k() { kubectl --context "$ctx" -n demo "$@"; }
here="$(cd "$(dirname "$0")" && pwd)"

kubectl --context "$ctx" cluster-info >/dev/null 2>&1 || { echo "cluster $ctx is not reachable"; exit 1; }
k delete pod payments-api --ignore-not-found --wait=true >/dev/null
kubectl --context "$ctx" apply -f "$here/multi-agent-stand.yaml" >/dev/null
# the stand declares the faults, but a task may have fixed them in place: put each one back
k set image deploy/release-web app=busybox:9.99-no-such-tag >/dev/null
k annotate deploy/release-web kubernetes.io/change-cause="release v2" --overwrite >/dev/null
k patch deploy report-batch --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"400m","memory":"512Mi"}}}]}}}}' >/dev/null
k patch cronjob nightly-sync -p '{"spec":{"suspend":false}}' >/dev/null
k set image cronjob/nightly-sync sync=registry.invalid/data/nightly-sync:2.4.1 >/dev/null
echo "stand reset:"
k get pod payments-api -o jsonpath='  payments-api   {.spec.containers[0].command}{"\n"}'
k get deploy release-web -o jsonpath='  release-web    {.spec.template.spec.containers[0].image}{"\n"}'
k get deploy report-batch -o jsonpath='  report-batch   requests {.spec.template.spec.containers[0].resources.requests}{"\n"}'
k get cronjob nightly-sync -o jsonpath='  nightly-sync   {.spec.jobTemplate.spec.template.spec.containers[0].image} suspend={.spec.suspend}{"\n"}'
