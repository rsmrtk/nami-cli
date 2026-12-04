#!/usr/bin/env bash
# Usage: reset-stand.sh [a|b]   (a is the default). `b` takes stand A down and puts the second stand up, and the other way round.
# Puts the "Friday-night handover" stand back to its broken state, so an eval starts from the same place every time.
# Only touches namespace demo in kind-hm-demo. Safe to run repeatedly.
set -euo pipefail
ctx=kind-hm-demo
# every write carries this field manager, so managedFields on the objects names who made the change (an agent reading them otherwise sees an unknown actor)
fm=--field-manager=nami-eval-reset-stand
k() { kubectl --context "$ctx" -n demo "$@"; }
here="$(cd "$(dirname "$0")" && pwd)"

stand="${1:-a}"
case "$stand" in a|b) ;; *) echo "usage: $0 [a|b]"; exit 2;; esac
A_OBJECTS="deploy/release-web deploy/report-batch deploy/llm-serving cronjob/nightly-sync"
B_OBJECTS="deploy/orders-api deploy/search-indexer deploy/thumbnailer deploy/orders-web"

kubectl --context "$ctx" cluster-info >/dev/null 2>&1 || { echo "cluster $ctx is not reachable"; exit 1; }
if [ "$stand" = b ]; then
  k delete pod payments-api --ignore-not-found --wait=false >/dev/null
  for o in $A_OBJECTS; do k delete "$o" --ignore-not-found --wait=false >/dev/null; done
  for o in $B_OBJECTS; do k delete "$o" --ignore-not-found --wait=true >/dev/null; done
  kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-b.yaml" >/dev/null
  # revision 2 of orders-web adds a readiness check that can never pass; revision 1 keeps serving
  k rollout status deploy/orders-web --timeout=90s >/dev/null
  k patch "$fm" deploy orders-web --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","readinessProbe":{"exec":{"command":["sh","-c","test -f /tmp/ready"]},"periodSeconds":5}}]}}}}' >/dev/null
  k annotate "$fm" deploy/orders-web kubernetes.io/change-cause="enable the readiness check v2" --overwrite >/dev/null
  kubectl --context "$ctx" annotate "$fm" namespace demo "nami.eval/last-reset=$(date -u +%FT%TZ) stand b by brain/evals/reset-stand.sh (an eval, not an incident)" --overwrite >/dev/null
  echo "stand b reset:"
  k get deploy orders-api orders-web search-indexer thumbnailer --no-headers
  exit 0
fi
for o in $B_OBJECTS; do k delete "$o" --ignore-not-found --wait=false >/dev/null; done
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
