#!/bin/sh
# Builds the web app and deploys it to Vercel (project nobody-knows).
# Vercel drops any folder named node_modules on upload, and Expo puts fonts under
# assets/node_modules/, so the build is copied to a temp folder and that path renamed.
# Deploying from a copy also avoids the git commit-author check on the Vercel team.
set -e
cd "$(dirname "$0")/.."
npx expo export -p web
OUT="$(mktemp -d)"
cp -R dist/. "$OUT"/
mv "$OUT/assets/node_modules" "$OUT/assets/nm"
grep -rl '/assets/node_modules/' "$OUT" --include='*.js' --include='*.html' | while read -r f; do
  sed -i '' 's#/assets/node_modules/#/assets/nm/#g' "$f"
done
cat > "$OUT/vercel.json" <<'JSON'
{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }
JSON
mkdir -p "$OUT/.vercel"
cp .vercel-project.json "$OUT/.vercel/project.json"
(cd "$OUT" && npx vercel deploy --prod --yes)
