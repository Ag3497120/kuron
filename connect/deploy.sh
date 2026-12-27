#!/bin/bash
# Puts kuron connect (kuron as a connector for Claude) on your own Cloudflare account. Run it in a terminal:
#   bash connect/deploy.sh
# It stops only for what you alone can give: the sign-in to Cloudflare, and the GitHub OAuth app. The secrets go straight
# to Cloudflare and are never written to a file or shown. It can be run again: what is already done is skipped.
set -euo pipefail
cd "$(dirname "$0")"
W="${WRANGLER:-npx --yes wrangler@4}"
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ask() { local v; read -r -p "$1" v; printf '%s' "$v"; }
have() { grep -qE "^$1 = \"[^\"]+\"" wrangler.toml; }
put() { node -e 'const fs=require("fs"),[k,v]=process.argv.slice(1);const s=fs.readFileSync("wrangler.toml","utf8");fs.writeFileSync("wrangler.toml",s.replace(new RegExp("^"+k+" = \"[^\"]*\"","m"),()=>k+" = \""+v+"\""))' "$1" "$2"; }

step "1/6 部品をそろえる / Cloudflare にサインイン"
[ -n "${WRANGLER:-}" ] || npm install --omit=dev --no-fund --no-audit
$W whoami 2>&1 | grep -q "You are logged in" || $W login

step "2/6 データの置き場（D1 と KV）"
if grep -q '^database_id = "REPLACE' wrangler.toml; then
  id=$($W d1 create kuron-connect 2>&1 | grep -oE '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}' | head -1 || true)
  [ -n "$id" ] || { echo "D1 を作れませんでした。もうある時は、その id を wrangler.toml の database_id に入れて、もう一度動かしてください。"; exit 1; }
  put database_id "$id"
fi
if grep -q '^id = "REPLACE' wrangler.toml; then
  id=$($W kv namespace create OAUTH_KV 2>&1 | grep -oE '"?id"? ?[=:] ?"[0-9a-f]{32}"' | grep -oE '[0-9a-f]{32}' | head -1 || true)
  [ -n "$id" ] || { echo "KV を作れませんでした。もうある時は、その id を wrangler.toml の id に入れて、もう一度動かしてください。"; exit 1; }
  put id "$id"
fi
$W d1 execute kuron-connect --remote --file schema.sql --yes

step "3/6 住所を決める（まだ誰も入れません）"
if ! have PUBLIC_ORIGIN; then
  url=$($W deploy 2>&1 | tee /dev/stderr | grep -oE 'https://kuron-connect\.[a-z0-9-]+\.workers\.dev' | head -1 || true)
  [ -n "$url" ] || url=$(ask "Worker の住所（https://kuron-connect.<名前>.workers.dev）: ")
  [[ "$url" =~ ^https://[a-z0-9.-]+$ ]] || { echo "住所の形が違います。"; exit 1; }
  put PUBLIC_ORIGIN "$url"
fi
url=$(sed -nE 's/^PUBLIC_ORIGIN = "([^"]+)"/\1/p' wrangler.toml)
echo "住所: $url"

step "4/6 GitHub のサインイン"
if ! have GITHUB_CLIENT_ID; then
  echo "GitHub で OAuth アプリを作ります（Settings › Developer settings › OAuth Apps › New OAuth App）。"
  echo "  Application name:           kuron connect"
  echo "  Homepage URL:               $url"
  echo "  Authorization callback URL: $url/callback"
  open "https://github.com/settings/applications/new" 2>/dev/null || true
  cid=$(ask "Client ID を貼って Enter: ")
  [[ "$cid" =~ ^[A-Za-z0-9._-]{8,}$ ]] || { echo "Client ID の形が違います。"; exit 1; }
  echo "同じページで Generate a new client secret を押し、次の問いに貼ってください（画面には出ません）。"
  $W secret put GITHUB_CLIENT_SECRET
  openssl rand -hex 32 | $W secret put SESSION_SECRET >/dev/null && echo "SESSION_SECRET を入れました"
  put GITHUB_CLIENT_ID "$cid"
fi

step "5/6 入れる人（あなたの GitHub だけ）"
if ! have ALLOWED_GITHUB_IDS; then
  name=$(ask "あなたの GitHub のユーザー名: ")
  [[ "$name" =~ ^[A-Za-z0-9-]{1,39}$ ]] || { echo "ユーザー名の形が違います。"; exit 1; }
  gid=$(curl -fsS "${GITHUB_API:-https://api.github.com}/users/$name" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const u=JSON.parse(s);if(!Number.isInteger(u.id))process.exit(1);process.stdout.write(String(u.id))})')
  put ALLOWED_GITHUB_IDS "$gid"
  echo "$name（番号 $gid）だけが入れます"
fi

step "6/6 設置"
$W deploy
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$url/mcp" || true)
[ "$code" = 401 ] && echo "確認: サインインなしの呼び出しは断られました（401）" || echo "注意: サインインなしの呼び出しの答えが $code でした（401 のはず）。1 分おいて確かめてください。"
echo
echo "Claude のコネクタに入れる URL:  $url/mcp"
