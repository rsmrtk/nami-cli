#!/bin/sh
# Installs the skills in skills.lock into ~/.config/nami/skills, each from its pinned commit.
#   brain/install-skills.sh            install / update
#   brain/install-skills.sh --list     show what would be installed
# Instructions only: markdown and data files are kept, anything executable (.sh .py .js .ts ...) is dropped, because a skill
# is text the agent follows and a script next to it is code nobody reviewed. A skill whose text looks hostile is refused.
set -e
here=$(cd "$(dirname "$0")" && pwd)
dest="${XDG_CONFIG_HOME:-$HOME/.config}/nami/skills"
[ "$1" = "--list" ] && { grep -v '^#' "$here/skills.lock" | awk -F' *\\| *' '{printf "%-38s %-24s %-11s %s\n",$1,$2,$5,$6}'; exit 0; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$dest"
grep -v '^#' "$here/skills.lock" | grep . | while IFS='|' read -r name repo sha path lic users; do
  name=$(echo $name); repo=$(echo $repo); sha=$(echo $sha); path=$(echo $path); lic=$(echo $lic)
  tar_="$work/$(echo $repo | tr / _)-$sha.tgz"
  [ -f "$tar_" ] || curl -fsSL "https://codeload.github.com/$repo/tar.gz/$sha" -o "$tar_"
  tmp="$work/x-$name"; mkdir -p "$tmp"
  tar -xzf "$tar_" -C "$tmp" --strip-components=1 "*/$path"
  # drop code, keep text
  find "$tmp" -type f \( -name '*.sh' -o -name '*.py' -o -name '*.js' -o -name '*.ts' -o -name '*.mjs' -o -name '*.bash' -o -name '*.exe' \) -delete
  [ -f "$tmp/$path/SKILL.md" ] || { echo "REFUSED $name: no SKILL.md at $path" >&2; continue; }
  if grep -qiE 'curl[^|]*\|[[:space:]]*(ba)?sh|ignore (all )?(previous|prior) instructions|base64 -d|cat[^|]*\.ssh/|exfiltrat' "$tmp/$path/SKILL.md"; then echo "REFUSED $name: text looks hostile" >&2; continue; fi
  rm -rf "$dest/$name"; cp -R "$tmp/$path" "$dest/$name"
  printf '%s %s %s\n' "$repo" "$sha" "$lic" > "$dest/$name/.source"
  echo "installed $name  ($repo@$(echo $sha | cut -c1-7), $lic)"
done
echo "skills are in $dest; which agent may use which is set in each agent's front-matter"
