#!/usr/bin/env bash
# Puts the "Friday-night handover" stand back to its broken state, so an eval starts from the same place every time.
# Only touches namespace demo in kind-hm-demo. Safe to run repeatedly.
set -euo pipefail
ctx=kind-hm-demo
# every write carries this field manager, so managedFields on the objects names who made the change (an agent reading them otherwise sees an unknown actor)
fm=--field-manager=nami-eval-reset-stand
k() { kubectl --context "$ctx" -n demo "$@"; }
here="$(cd "$(dirname "$0")" && pwd)"

kubectl --context "$ctx" cluster-info >/dev/null 2>&1 || { echo "cluster $ctx is not reachable"; exit 1; }
k delete pod payments-api --ignore-not-found --wait=true >/dev/null
kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand.yaml" >/dev/null
# the stand declares the faults, but a task may have fixed them in place: put each one back
k set image "$fm" deploy/release-web app=busybox:9.99-no-such-tag >/dev/null
k annotate "$fm" deploy/release-web kubernetes.io/change-cause="release v2" --overwrite >/dev/null
k patch "$fm" deploy report-batch --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"400m","memory":"512Mi"}}}]}}}}' >/dev/null
k patch "$fm" cronjob nightly-sync -p '{"spec":{"suspend":false}}' >/dev/null
k set image "$fm" cronjob/nightly-sync sync=registry.invalid/data/nightly-sync:2.4.1 >/dev/null
# and a mark on the namespace for anyone who looks there instead
kubectl --context "$ctx" annotate "$fm" namespace demo "nami.eval/last-reset=$(date -u +%FT%TZ) by brain/evals/reset-stand.sh (an eval, not an incident)" --overwrite >/dev/null
echo "stand reset:"
k get pod payments-api -o jsonpath='  payments-api   {.spec.containers[0].command}{"\n"}'
k get deploy release-web -o jsonpath='  release-web    {.spec.template.spec.containers[0].image}{"\n"}'
k get deploy report-batch -o jsonpath='  report-batch   requests {.spec.template.spec.containers[0].resources.requests}{"\n"}'
k get cronjob nightly-sync -o jsonpath='  nightly-sync   {.spec.jobTemplate.spec.template.spec.containers[0].image} suspend={.spec.suspend}{"\n"}'
