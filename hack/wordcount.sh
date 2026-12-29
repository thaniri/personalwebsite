#!/usr/bin/env bash
# Print the word count and reading time of a post, leaving out its front matter
# and diagrams.
#
# Usage: hack/wordcount.sh <post.md>
#
# Hugo does the counting: the post is rendered in a temporary copy of the site
# where diagrams render to nothing, and Hugo's own .WordCount and .ReadingTime
# are read back. The post can live anywhere, including drafts/.
#
# Runs inside the Nix dev shell (re-executing itself via `nix develop` if hugo
# is not on PATH).
set -euo pipefail

if [[ $# -ne 1 || "$1" == -* ]]; then
  echo "Usage: $0 <post.md>" >&2
  exit 2
fi
post="$1"
if [[ ! -f "$post" ]]; then
  echo "$0: no such file: $post" >&2
  exit 1
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v hugo >/dev/null; then
  exec nix develop "$repo_root" --command "$repo_root/hack/wordcount.sh" "$post"
fi

site="$(mktemp -d)"
trap 'rm -rf "$site"' EXIT

# The rest of the content is needed for relref links to resolve.
cp -R "$repo_root/config.toml" "$repo_root/content" "$repo_root/layouts" "$site/"

# Front matter is dropped because Hugo refuses to build a draft whose date is
# still a placeholder, such as 2027-??-??.
if ! awk '
  { line = $0; sub(/[ \t\r]+$/, "", line) }
  NR == 1 && (line == "---" || line == "+++") { fence = line; next }
  fence != "" { if (line == fence) fence = ""; next }
  { print }
  END { exit fence != "" }
' "$post" > "$site/content/blog/wordcount-target.md"; then
  echo "$0: front matter is never closed: $post" >&2
  exit 1
fi

# Shortcodes with a closing tag must mention .Inner, or Hugo rejects them.
cat > "$site/layouts/shortcodes/mermaid.html" <<'TEMPLATE'
{{- $_ := .Inner -}}
TEMPLATE
mkdir -p "$site/layouts/_markup"
for lang in mermaid goat; do
  echo '{{- /* no output */ -}}' > "$site/layouts/_markup/render-codeblock-$lang.html"
done

cat > "$site/layouts/home.html" <<'TEMPLATE'
{{- with site.GetPage "/blog/wordcount-target.md" -}}
{{ .WordCount }} words, {{ .ReadingTime }} min read
{{ end -}}
TEMPLATE

# Unpublished posts are built too, in case this one links to them.
if ! log="$(hugo --source "$site" --themesDir "$repo_root/themes" \
  --buildDrafts --buildFuture --buildExpired 2>&1)"; then
  echo "$log" >&2
  exit 1
fi
cat "$site/public/index.html"
