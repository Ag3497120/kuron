#!/bin/bash
# Puts the try site's server online: the Cloudflare Worker in this folder (kuron/live), then connects the try page on
# GitHub Pages to it. Run it in a terminal:   bash ~/Downloads/simureal/kuron/live/deploy-try.sh
# It asks only for what you alone can give: the GitHub OAuth app's Client ID and secret, and the Anthropic key. The key and
# the secrets go straight to Cloudflare (wrangler secret put): they are never written to a file and never shown.
# It can be run again: what is already done is skipped (an existing database, a Client ID already set).
set -euo pipefail
cd "$(dirname "$0")"
W="npx --yes wrangler@4"
REPO="Ag3497120/kuron"
PAGE="https://ag3497120.github.io/kuron/try/"
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ask() { local v; read -r -p "$1" v; printf '%s' "$v"; }

step "1/8 Cloudflare"
$W whoami 2>&1 | grep -q "You are logged in" || $W login

step "2/8 The database (D1: one row per visitor per day, and the site's budget)"
if grep -q "REPLACE-WITH-THE-ID" wrangler.toml; then
  id=$($W d1 create kuron-live 2>&1 | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1 || true)
  if [ -z "$id" ]; then
    id=$($W d1 list --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).find(x=>x.name==="kuron-live");process.stdout.write(d?d.uuid:"")})')
  fi
  [ -n "$id" ] || { echo "The database could not be made or found."; exit 1; }
  sed -i '' "s/REPLACE-WITH-THE-ID-FROM-wrangler-d1-create/$id/" wrangler.toml
  echo "database_id = $id (written to wrangler.toml)"
fi
$W d1 execute kuron-live --remote --file schema.sql --yes

step "3/8 The Worker, once, to learn its address"
url=$($W deploy 2>&1 | tee /dev/stderr | grep -oE 'https://kuron-live\.[a-z0-9-]+\.workers\.dev' | head -1 || true)
[ -n "$url" ] || url=$(ask "The Worker's address (https://kuron-live.<name>.workers.dev): ")
echo "Worker: $url"

step "4/8 GitHub sign-in (an OAuth app)"
if grep -q '^GITHUB_CLIENT_ID = ""' wrangler.toml; then
  echo "Create an OAuth app on GitHub (the page opens now). Fill in:"
  echo "  Application name:           kuron try"
  echo "  Homepage URL:               $PAGE"
  echo "  Authorization callback URL: $url/api/live/callback"
  open "https://github.com/settings/applications/new" 2>/dev/null || true
  cid=$(ask "Paste the Client ID and press Enter: ")
  [[ "$cid" =~ ^[A-Za-z0-9._-]{8,}$ ]] || { echo "That does not look like a Client ID."; exit 1; }
  sed -i '' "s/^GITHUB_CLIENT_ID = \"\"/GITHUB_CLIENT_ID = \"$cid\"/" wrangler.toml
  echo "On the same GitHub page press \"Generate a new client secret\", copy it, and paste it at the next prompt (it is not shown)."
  $W secret put GITHUB_CLIENT_SECRET
fi

step "5/8 The Anthropic key (from the Console organization whose Billing page shows the credits to use; auto-reload off)"
echo "Paste the key at the next prompt (it is not shown). It goes only to Cloudflare."
$W secret put ANTHROPIC_API_KEY

step "6/8 The sign-in's signing key (made here, never shown)"
openssl rand -hex 32 | $W secret put SESSION_SECRET >/dev/null && echo "SESSION_SECRET set"

step "7/8 The Worker again, with everything"
$W deploy >/dev/null && echo "deployed: $url"
curl -fsS "$url/api/try/me" && echo || echo "(the Worker did not answer yet; it may take a minute)"

step "8/8 The try page on GitHub Pages, connected to the Worker"
gh variable set KURON_TRY_API --body "$url" -R "$REPO"
gh workflow run pages.yml -R "$REPO"
echo
echo "Done. In a minute or two: $PAGE"
echo "Commit live/wrangler.toml (the database id and the Client ID are not secrets)."
