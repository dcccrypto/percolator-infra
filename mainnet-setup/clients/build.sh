#!/usr/bin/env bash
# build.sh LEAN_CHECKOUT: bundles the clients of percolator-lean at the commit in SOURCE.json into lean-clients.mjs, and says whether the bytes are the same as before.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); lean=$(cd "$1" && pwd)
want=$(node -p "JSON.parse(require('fs').readFileSync('$here/SOURCE.json')).commit")
have=$(git -C "$lean" rev-parse HEAD)
[ "$want" = "$have" ] || { echo "the checkout is at $have, SOURCE.json says $want"; exit 1; }
[ -z "$(git -C "$lean" status --porcelain --untracked-files=no)" ] || { echo "the checkout has changes"; exit 1; }
out=$(mktemp -d)/lean-clients.mjs
"$here/../node_modules/.bin/esbuild" "$here/entry.ts" --bundle --platform=node --format=esm --packages=external --alias:@lean="$lean/companions" --legal-comments=none --log-level=warning --outfile="$out"
# esbuild writes the path of every source file into a comment; the checkout's own place must not be in the bytes
node -e '
const fs=require("fs"),c=require("crypto");const [,out,here]=process.argv;
const s=fs.readFileSync(out,"utf8").replace(/^\/\/ .*\/companions\//gm,"// percolator-lean/companions/");
fs.writeFileSync(here+"/lean-clients.mjs",s);const h=c.createHash("sha256").update(s).digest("hex"),f=here+"/SOURCE.json",j=JSON.parse(fs.readFileSync(f));
console.log(h===j.sha256?"same bytes":"NEW BYTES "+h);j.sha256=h;fs.writeFileSync(f,JSON.stringify(j,null,2)+"\n");' "$out" "$here"
