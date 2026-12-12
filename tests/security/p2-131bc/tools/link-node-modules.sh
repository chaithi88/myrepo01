#!/usr/bin/env bash
# Symlink farm (NEVER npm install / copy node_modules; inodes are tight). usage: link-node-modules.sh <source-worktree> <dest-worktree>
# @rideguard/* are re-created as RELATIVE links inside the destination so workspace packages resolve to the destination's own packages (and its dist).
set -euo pipefail; SRC=$1/node_modules; DST=$2
rm -rf $DST/node_modules; mkdir $DST/node_modules
for f in $SRC/* $SRC/.bin; do n=$(basename $f); [ "$n" = "@rideguard" ] && continue; ln -s "$f" $DST/node_modules/$n; done
mkdir $DST/node_modules/@rideguard; for l in $SRC/@rideguard/*; do ln -s "$(readlink $l)" $DST/node_modules/@rideguard/$(basename $l); done
rm -rf $DST/services/cloud-api/node_modules; ln -s $1/services/cloud-api/node_modules $DST/services/cloud-api/node_modules
$DST/node_modules/.bin/tsc -p $DST/packages/domain/tsconfig.json; $DST/node_modules/.bin/tsc -p $DST/packages/device-adapters/tsconfig.json
echo "linked $DST from $1"
