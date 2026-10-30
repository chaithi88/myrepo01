#!/bin/bash
# P2-112s (from P2-108s) full workspace build (sequential), dependency order.
W=${W:?}; TAG=${TAG:?}; cd $W
echo "# reviewed=$(git rev-parse HEAD) full workspace build (sequential)"
for w in domain device-adapters api-client ui cloud-api edge delegate-web parent-web rcc teacher-web website display contracts parent-mobile; do
  d=$(node -e "const fs=require('fs');for(const r of ['packages','services','apps']){for(const x of fs.readdirSync(r)){try{const p=JSON.parse(fs.readFileSync(r+'/'+x+'/package.json'));if(p.name==='@rideguard/$w'){console.log(r+'/'+x+' '+(p.scripts&&p.scripts.build?'Y':'N'))}}catch{}}}")
  set -- $d
  if [ "$2" = Y ]; then npm run build -w @rideguard/$w > /tmp/p2112s-${TAG}-build-$w.txt 2>&1; echo "BUILD @rideguard/$w exit=$?"; else echo "@rideguard/$w ($1) no build script"; fi
done
for x in packages/* services/* apps/*; do [ -f $x/package.json ] || echo "$x: no package.json (not a workspace)"; done
node -e "const fs=require('fs');for(const r of ['packages','services','apps']){for(const x of fs.readdirSync(r)){try{const p=JSON.parse(fs.readFileSync(r+'/'+x+'/package.json'));console.log('workspace',p.name)}catch{}}}"
echo BUILDDONE
