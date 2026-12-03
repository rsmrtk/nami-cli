#!/bin/sh
# Installs nami + its brain (agents, tools, guards) for the current user. Safe to re-run.
#   git clone <repo> && cd <repo> && brain/install.sh
# Env: NAMI_INSTALL_BUN=1 installs bun if missing; NAMI_SKIP_DEPS=1 skips `bun install`; NAMI_BIN=dir for the launcher (default ~/.local/bin).
set -e
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
cfg="${XDG_CONFIG_HOME:-$HOME/.config}/nami"
bin="${NAMI_BIN:-$HOME/.local/bin}"

if ! command -v bun >/dev/null 2>&1; then
  if [ "$NAMI_INSTALL_BUN" = 1 ]; then curl -fsSL https://bun.sh/install | bash; PATH="$HOME/.bun/bin:$PATH"
  else echo "bun is required (https://bun.sh). Install it, or re-run with NAMI_INSTALL_BUN=1." >&2; exit 1; fi
fi

[ "$NAMI_SKIP_DEPS" = 1 ] || (cd "$root" && bun install --frozen-lockfile 2>/dev/null || bun install)

mkdir -p "$cfg" "$bin"
if [ -d "$cfg/tool" ] && [ ! -L "$cfg/tool" ]; then mv "$cfg/tool" "$cfg/tool.pre-brain"; fi
for d in tool agent plugin; do ln -sfn "$here/$d" "$cfg/$d"; done
ln -sfn "$here/shift.yaml" "$cfg/shift.yaml"
# our own playbooks live next to the third-party ones in the skills folder, one link each (nothing there is overwritten)
mkdir -p "$cfg/skills"
for d in "$here"/skills/*/; do ln -sfn "${d%/}" "$cfg/skills/$(basename "$d")"; done

# launcher: runs nami from this checkout, in the directory you call it from
cat > "$bin/nami" <<LAUNCH
#!/bin/sh
here=\$PWD
# NAMI_PERIMETER=1: nothing leaves the machine except calls to your model: no update check, no model-catalog download, no sharing,
# no language-server downloads, no per-project config from a repository you just cloned.
if [ -n "\$NAMI_PERIMETER" ]; then
  export NAMI_DISABLE_AUTOUPDATE=1 NAMI_DISABLE_MODELS_FETCH=1 NAMI_DISABLE_SHARE=1 NAMI_DISABLE_LSP_DOWNLOAD=1 NAMI_DISABLE_PROJECT_CONFIG=1 NAMI_DISABLE_EXTERNAL_SKILLS=1
fi
cd "$root/packages/nami" || exit 1
if [ \$# -eq 0 ]; then exec bun run src/index.ts "\$here"; fi
if [ "\$1" = run ]; then shift; exec bun run src/index.ts run --dir "\$here" "\$@"; fi
exec bun run src/index.ts "\$@"
LAUNCH
chmod +x "$bin/nami"

echo "installed: $bin/nami  (brain linked into $cfg)"
case ":$PATH:" in *":$bin:"*) ;; *) echo "add to PATH:  export PATH=\"$bin:\$PATH\"" ;; esac
echo "next: put your model key in nami (nami auth login). Keys are never copied by the installer or by deploy.sh."
