#!/bin/sh
# Releases yoohoo-cli: bumps the version, tests, publishes to npm, tags and pushes.
#
#   scripts/release.sh            # patch: 0.4.3 -> 0.4.4
#   scripts/release.sh minor      # 0.4.3 -> 0.5.0
#   scripts/release.sh 0.5.1      # an exact version
#
# Afterwards, tell the app from the private Yoohoo repo: pnpm announce:cli <version>
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

# Only the release goes into the commit, so start from a clean tree.
if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash your changes first. This script commits only the release." >&2
  exit 1
fi
if [ "$(git rev-parse --abbrev-ref HEAD)" != "main" ]; then
  echo "Run this on main." >&2
  exit 1
fi
if ! npm whoami >/dev/null 2>&1; then
  echo "npm isn't signed in. Run npm login, then try again." >&2
  exit 1
fi

current=$(node -p "require('./package.json').version")
next=$(node -e '
  const [cur, bump = "patch"] = process.argv.slice(1);
  if (/^\d+\.\d+\.\d+$/.test(bump)) { console.log(bump); process.exit(0); }
  const [a, b, c] = cur.split(".").map(Number);
  const out = { major: [a + 1, 0, 0], minor: [a, b + 1, 0], patch: [a, b, c + 1] }[bump];
  if (!out) { console.error("Say patch, minor, major or a version like 0.5.0."); process.exit(1); }
  console.log(out.join("."));
' "$current" "${1:-patch}")

if [ "$(printf '%s\n%s\n' "$current" "$next" | sort -V | tail -1)" != "$next" ] || [ "$current" = "$next" ]; then
  echo "$next isn't newer than $current." >&2
  exit 1
fi
if npm view "yoohoo-cli@$next" version >/dev/null 2>&1; then
  echo "yoohoo-cli $next is already on npm." >&2
  exit 1
fi

echo "Releasing yoohoo-cli $current -> $next"

# package.json and the version the CLI sends to the server (a test checks the two match).
node -e '
  const fs = require("fs");
  const v = process.argv[1];
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  pkg.version = v;
  fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
  fs.writeFileSync("src/version.ts", fs.readFileSync("src/version.ts", "utf8").replace(/CLI_VERSION = '\''[^'\'']*'\''/, "CLI_VERSION = '\''" + v + "'\''"));
' "$next"

undo() {
  echo "Stopped. Putting the version back to $current." >&2
  git checkout -- package.json src/version.ts
}

npm test || { undo; exit 1; }
npm publish || { undo; exit 1; }

git add package.json src/version.ts
git commit -q -m "Release yoohoo-cli $next"
git tag "v$next"
git push -q --follow-tags

echo
echo "yoohoo-cli $next is on npm, and main is pushed."
echo "Now tell the app, from the private Yoohoo repo: pnpm announce:cli $next"
