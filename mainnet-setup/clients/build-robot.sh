#!/usr/bin/env bash
# build-robot.sh ROBOT_CHECKOUT: bundles the price robot for SOL at the commit in ROBOT.json, and says for each file whether its bytes are the same as before. --check: writes nothing, fails on other bytes.
#   sol-robot.mjs             its reading of its settings and its check of the price set: setup.mjs asks these
#   sol-robot.settings.json   its example of a settings file; only the homes get neutral names
#   ../rehearse/sol-robot-main.mjs, sol-robot-kit.mjs   the robot itself, and the services that it asks as its own tests play them
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); robot=$(cd "$1" && pwd); check=${2:-}
want=$(node -p "JSON.parse(require('fs').readFileSync('$here/ROBOT.json')).commit"); have=$(git -C "$robot" rev-parse HEAD)
[ "$want" = "$have" ] || { echo "the checkout is at $have, ROBOT.json says $want"; exit 1; }
[ -z "$(git -C "$robot" status --porcelain --untracked-files=no)" ] || { echo "the checkout has changes"; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
b() { "$here/../node_modules/.bin/esbuild" "$1" --bundle --platform=node --format=esm --packages=external --alias:@robot="$robot" --legal-comments=none --log-level=warning --outfile="$tmp/$2"; }
b "$here/robot.ts" sol-robot.mjs; b "$robot/src/lean-sol-pusher.ts" sol-robot-main.mjs; b "$here/robot-kit.ts" sol-robot-kit.mjs
node -e '
const fs=require("fs"),c=require("crypto"),[,tmp,here,robot,check]=process.argv,f=here+"/ROBOT.json",j=JSON.parse(fs.readFileSync(f));let other=0;
const x=JSON.parse(fs.readFileSync(robot+"/src/lean/solprice/example/settings.json"));x.robots.forEach((r,i)=>{r.home="home-"+(i+1)});fs.writeFileSync(tmp+"/sol-robot.settings.json",JSON.stringify(x,null,2)+"\n");
for(const n of ["sol-robot.mjs","sol-robot.settings.json","sol-robot-main.mjs","sol-robot-kit.mjs"]){
  // esbuild writes the path of every source file into a comment; the checkout`s own place must not be in the bytes
  const s=fs.readFileSync(tmp+"/"+n,"utf8").replace(/^\/\/ .*?((?:src\/|robot(?:-kit)?\.ts).*)$/gm,"// $1"),h=c.createHash("sha256").update(s).digest("hex"),to=here+(/main|kit/.test(n)?"/../rehearse/":"/")+n;
  const same=j.files[n]===h&&fs.existsSync(to)&&fs.readFileSync(to,"utf8")===s;console.log((same?"same bytes ":"NEW BYTES  ")+n+" "+h);if(!same)other++;if(!check){fs.writeFileSync(to,s);j.files[n]=h;}}
if(!check)fs.writeFileSync(f,JSON.stringify(j,null,2)+"\n");else if(other)process.exit(1);' "$tmp" "$here" "$robot" "$check"
