#!/bin/sh
# Ships this checkout to another machine and installs it there. Same logic everywhere: stream the tracked files, run install.sh.
#   brain/deploy.sh ssh user@host [dir]       EC2 / any node (for SSM use a ProxyCommand in ~/.ssh/config)
#   brain/deploy.sh pod namespace/pod [dir]   a running pod (needs tar and sh in the image; bun is installed on the pod)
#   brain/deploy.sh local dir                 unpack into a directory and install for the current user (also the self-test)
# Ships working-tree files that git knows (tracked + untracked, not ignored). Never ships keys: set the model key on the target.
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
mode=${1:?usage: deploy.sh ssh|pod|local <target> [dir]}
target=${2:?missing target}
dir=${3:-nami}

# never ships: the audit trail and other .naki journals, local databases, key material and env files (a model key is set on the target, never copied)
never='(^|/)(\.naki/[^/]*\.(jsonl|db)|\.env($|\.[^e])|[^/]*\.(pem|key|p12|pfx|kdbx)|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*credentials[^/]*|evals/results/.*)$'
pack() { (cd "$root" && git ls-files -z -co --exclude-standard | tr '\0' '\n' | grep -Ev "$never" | while IFS= read -r f; do [ -e "$f" ] && printf '%s\n' "$f"; done | tar -czf - -T -); }
remote="mkdir -p $dir && tar xzf - -C $dir && NAMI_INSTALL_BUN=1 sh $dir/brain/install.sh"

case "$mode" in
  ssh)   pack | ssh "$target" "$remote" ;;
  pod)   ns=${target%%/*}; pod=${target#*/}; pack | kubectl exec -i -n "$ns" "$pod" -- sh -c "$remote" ;;
  local) pack | sh -c "mkdir -p '$target' && tar xzf - -C '$target' && sh '$target/brain/install.sh'" ;;
  *) echo "unknown mode $mode" >&2; exit 2 ;;
esac
echo "done. On the target: set the model key (nami auth login), then run: nami"
