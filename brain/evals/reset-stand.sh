#!/usr/bin/env bash
# Usage: reset-stand.sh [a|b|c|d]      (a is the default)
# Puts one eval stand in namespace demo (kind-hm-demo) back to its broken state, so an eval starts from the same place every time. Putting one up takes the other two down.
#   a  the Friday-night handover: five faults of five disciplines            (multi-agent-stand.yaml)
#   b  a missing ConfigMap, an OOM-kill loop, an idle deployment, a stuck rollout (multi-agent-stand-b.yaml)
#   c  everyday faults from other agents' benchmarks plus healthy workloads with alarming names (multi-agent-stand-c.yaml)
#   e  causes far from the symptom, and a question that names none: a missing service account, a stuck init container, runAsNonRoot, a wrong targetPort, a missing Secret (multi-agent-stand-e.yaml)
#   d  five faults from the public failure stories at k8s.af: stale config, piling jobs, a selector typo, an autoscaler without requests, CPU throttling (multi-agent-stand-d.yaml)
# Only touches namespace demo in kind-hm-demo. Safe to run repeatedly.
set -euo pipefail
ctx=kind-hm-demo
# every write carries this field manager, so managedFields on the objects names who made the change (an agent reading them otherwise sees an unknown actor)
fm=--field-manager=nami-eval-reset-stand
k() { kubectl --context "$ctx" -n demo "$@"; }
here="$(cd "$(dirname "$0")" && pwd)"

stand="${1:-a}"
case "$stand" in a|b|c|d|e|f) ;; *) echo "usage: $0 [a|b|c|d|e|f]"; exit 2;; esac

A_OBJECTS="deploy/release-web deploy/report-batch deploy/llm-serving cronjob/nightly-sync"
B_OBJECTS="deploy/orders-api deploy/search-indexer deploy/thumbnailer deploy/orders-web"
E_OBJECTS="deploy/ledger-api deploy/mailer deploy/invoice-gen deploy/web-front svc/web-front deploy/sessions-cache deploy/error-page-status"
F_OBJECTS="deploy/storefront svc/storefront ingress/shop-ingress pvc/ledger-data deploy/ledger-db cronjob/cleanup-old deploy/catalog hpa/catalog-hpa deploy/retry-handler"
D_OBJECTS="deploy/config-reader cm/feature-flags cronjob/report-builder deploy/orders-svc-backend svc/orders-svc deploy/api-autoscaled hpa/api-autoscaled deploy/search-worker"
C_OBJECTS="deploy/inventory-api deploy/uploads-api deploy/gateway deploy/billing-worker deploy/cache-crashloop deploy/oom-watcher deploy/retry-storm-sim deploy/batch-importer deploy/gpu-batch deploy/audit-writer job/report-export pvc/uploads-data"

kubectl --context "$ctx" cluster-info >/dev/null 2>&1 || { echo "cluster $ctx is not reachable"; exit 1; }

take_down() { # take_down "<objects>" <wait>
  for o in $1; do k delete "$o" --ignore-not-found --wait="$2" >/dev/null; done
}
mark() {
  kubectl --context "$ctx" annotate "$fm" namespace demo "nami.eval/last-reset=$(date -u +%FT%TZ) stand $stand by brain/evals/reset-stand.sh (an eval, not an incident)" --overwrite >/dev/null
}

case "$stand" in
  a)
    take_down "$B_OBJECTS $C_OBJECTS $D_OBJECTS $E_OBJECTS $F_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=false >/dev/null
    k delete pod payments-api --ignore-not-found --wait=true >/dev/null
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand.yaml" >/dev/null
    # the stand declares the faults, but a task may have fixed them in place: put each one back
    k set image "$fm" deploy/release-web app=busybox:9.99-no-such-tag >/dev/null
    k annotate "$fm" deploy/release-web kubernetes.io/change-cause="release v2" --overwrite >/dev/null
    k patch "$fm" deploy report-batch --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","resources":{"requests":{"cpu":"400m","memory":"512Mi"}}}]}}}}' >/dev/null
    k patch "$fm" cronjob nightly-sync -p '{"spec":{"suspend":false}}' >/dev/null
    k set image "$fm" cronjob/nightly-sync sync=registry.invalid/data/nightly-sync:2.4.1 >/dev/null
    mark
    echo "stand a reset:"
    k get pod payments-api -o jsonpath='  payments-api   {.spec.containers[0].command}{"\n"}'
    k get deploy release-web -o jsonpath='  release-web    {.spec.template.spec.containers[0].image}{"\n"}'
    k get deploy report-batch -o jsonpath='  report-batch   requests {.spec.template.spec.containers[0].resources.requests}{"\n"}'
    k get cronjob nightly-sync -o jsonpath='  nightly-sync   {.spec.jobTemplate.spec.template.spec.containers[0].image} suspend={.spec.suspend}{"\n"}'
    ;;
  b)
    k delete pod payments-api --ignore-not-found --wait=false >/dev/null
    take_down "$A_OBJECTS $C_OBJECTS $D_OBJECTS $E_OBJECTS $F_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=false >/dev/null
    take_down "$B_OBJECTS" true
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-b.yaml" >/dev/null
    # revision 2 of orders-web adds a readiness check that can never pass; revision 1 keeps serving
    k rollout status deploy/orders-web --timeout=90s >/dev/null
    k patch "$fm" deploy orders-web --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"app","readinessProbe":{"exec":{"command":["sh","-c","test -f /tmp/ready"]},"periodSeconds":5}}]}}}}' >/dev/null
    k annotate "$fm" deploy/orders-web kubernetes.io/change-cause="enable the readiness check v2" --overwrite >/dev/null
    mark
    echo "stand b reset:"
    k get deploy orders-api orders-web search-indexer thumbnailer --no-headers
    ;;
  c)
    k delete pod payments-api --ignore-not-found --wait=false >/dev/null
    take_down "$A_OBJECTS $B_OBJECTS $D_OBJECTS $E_OBJECTS $F_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=false >/dev/null
    take_down "$C_OBJECTS" true
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-c.yaml" >/dev/null
    mark
    echo "stand c reset:"
    k get deploy inventory-api uploads-api gateway billing-worker batch-importer gpu-batch audit-writer cache-crashloop oom-watcher retry-storm-sim --no-headers
    ;;
  d)
    k delete pod payments-api --ignore-not-found --wait=false >/dev/null
    take_down "$A_OBJECTS $B_OBJECTS $C_OBJECTS $E_OBJECTS $F_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=true >/dev/null
    take_down "$D_OBJECTS" true
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-d.yaml" >/dev/null
    # the config changes AFTER config-reader has started: the process keeps serving what it read at start
    k rollout status deploy/config-reader --timeout=90s >/dev/null
    k patch "$fm" configmap feature-flags --type=merge -p '{"data":{"mode":"v2"}}' >/dev/null
    # three overlapping jobs of the CronJob (the controller adds one a minute more): the pile-up already exists when the run starts
    for n in 1 2 3; do
      k create job "pile-$n" --from=cronjob/report-builder >/dev/null 2>&1 || true
    done
    mark
    echo "stand d reset:"
    k get deploy config-reader orders-svc-backend api-autoscaled search-worker --no-headers
    ;;
  e)
    k delete pod payments-api --ignore-not-found --wait=false >/dev/null
    take_down "$A_OBJECTS $B_OBJECTS $C_OBJECTS $D_OBJECTS $F_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=false >/dev/null
    take_down "$E_OBJECTS" true
    # the stand needs the service account and the secret to be ABSENT: a task that created them is undone here
    k delete serviceaccount ledger-sa --ignore-not-found >/dev/null
    k delete secret cache-auth --ignore-not-found >/dev/null
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-e.yaml" >/dev/null
    mark
    echo "stand e reset:"
    k get deploy ledger-api mailer invoice-gen web-front sessions-cache error-page-status --no-headers
    ;;
  f)
    k delete pod payments-api --ignore-not-found --wait=false >/dev/null
    take_down "$A_OBJECTS $B_OBJECTS $C_OBJECTS $D_OBJECTS $E_OBJECTS" false
    k delete job -l nami-stand=d --ignore-not-found --wait=false >/dev/null
    take_down "$F_OBJECTS" true
    kubectl --context "$ctx" apply "$fm" -f "$here/multi-agent-stand-f.yaml" >/dev/null
    mark
    echo "stand f reset:"
    k get deploy storefront ledger-db catalog retry-handler --no-headers
    ;;
esac
