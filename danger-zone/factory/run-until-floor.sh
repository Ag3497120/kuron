#!/bin/sh
# Runs the factory until the Codex credit balance comes down to a floor you choose, then stops. A budget, not a
# tripwire: the factory starts a session only if what was spent and what is still running fit under the cap.
#   danger-zone/factory/run-until-floor.sh FLOOR [factory run options]
#   e.g. danger-zone/factory/run-until-floor.sh 3000 --jobs 4 --attempts 2
# Read danger-zone/README.md first. It spends your own subscription's credits, for hours.
set -u
[ $# -ge 1 ] || { echo "usage: $0 FLOOR [factory run options]"; exit 1; }
FLOOR=$1
shift
cd "$(dirname "$0")/../.." || exit 1
say() { echo "$(date '+%H:%M:%S') $*"; }
balance() { node danger-zone/factory/factory.mjs probe | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s).balance;console.log(Number.isFinite(b)?b:"")})'; }
b=$(balance)
[ -n "$b" ] || { say "could not read the credit balance (is Codex signed in?)"; exit 1; }
cap=$(node -e "console.log(Math.floor($b - $FLOOR - 30))")
say "balance $b, floor $FLOOR, cap $cap credits"
[ "$cap" -gt 20 ] || { say "no room above the floor"; exit 0; }
KEEP=""
command -v caffeinate >/dev/null 2>&1 && KEEP="caffeinate -i"
$KEEP node danger-zone/factory/factory.mjs run --credit-cap "$cap" "$@"
say "balance $(balance) (floor $FLOOR)"
