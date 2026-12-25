# kuron を試すサイト（ブラウザ版）

`https://ag3497120.github.io/kuron/try/` で、kuron for Mac と同じ画面をブラウザで試せます。設計役も、舞台のボタンを演じる役も
Claude Haiku 5.5 です。

## しくみ

| 部分 | 置き場 | すること |
|---|---|---|
| ページ | GitHub Pages（`pages/try/`。`pages/build.mjs` が `app/index.html` から作る） | kuron for Mac の画面そのもの。`pages/try/host.js` が土台の代わりに、ブラウザの中で答える |
| 舞台と会話 | 訪問者のブラウザ（localStorage） | サーバーには残らない |
| モデルへの入口 | Cloudflare Worker（`live/`、live 試験と同じ Worker） | GitHub でサインイン、Haiku 5.5 だけを通す、1 人あたりとサイト全体の上限 |

- 受け口は `/api/try/me` と `/api/try/messages`（`live/server/try.js`）。モデルは `TRY_MODEL` に固定し、送れるのは kuron の
  ターンの形（指示文・やりとり・kuron の手）だけ。大きさにも上限があります。
- 1 回ごとに、訪問者の 1 日の上限（`TRY_USER_DAILY_USD`、いまは $1）と、サイト全体の 1 日（`LIVE_DAILY_USD`）・合計
  （`LIVE_BUDGET_USD`、$200）の上限から取り置き、使った額で精算します（D1 の `try_usage` と `budget`）。日付は UTC
  （日本時間の朝 9 時に変わります）。
- サイト全体の 1 日は `auto` で、合計の残り（前の日までに使った額を引いたもの）を、`LIVE_END` までの残りの日数（今日を
  含む）で割った額です。使わなかった日の分は次の日以降に回るので、期間の終わりまでに合計を使い切れます。決まった額に
  するなら、ドルの数を書きます。
- 訪問者の GitHub の ID は、ハッシュにしてだけ Anthropic に送ります（`metadata.user_id`）。
- 試せる期間は `LIVE_START`〜`LIVE_END`（いまは 12/16 の日本時間の終わりまで）です。名前は live 試験の名残りで、
  live 試験の受け口（`/api/live/design`）は閉じています（`LIVE_DESIGN = "on"` のときだけ動きます）。
- サインインの前に、サイトの説明と注意（18 歳以上、AI が答えること、Anthropic とは関係ないこと、人の情報を書かないこと、
  会話はブラウザにだけ残ること、上限）を見せ、同意してから GitHub に進みます。

## 本人がすること（台本でまとめて）

```bash
bash ~/Downloads/simureal/kuron/live/deploy-try.sh
```

台本が順に進めます。止まって聞くのは、GitHub の OAuth アプリの Client ID と Client secret、Anthropic の鍵だけです（鍵と秘密の値は画面に出ず、Cloudflare にだけ入ります）。鍵だけを入れ直すときは:

```bash
cd ~/Downloads/simureal/kuron/live && npx --yes wrangler@4 secret put ANTHROPIC_API_KEY
```

## 本人がすること（手で一つずつするなら）

鍵はチャットに貼らず、ご自分の端末で入れてください。

1. Anthropic の Console で、Team プランの $200 がある組織に、このサイト用のワークスペースと鍵を作り、ワークスペースに
   使う額の上限をかける。
2. `cd kuron/live` で `npx wrangler login`。
3. `npx wrangler d1 create kuron-live` で出た id を `live/wrangler.toml` の `database_id` に入れ、
   `npx wrangler d1 execute kuron-live --remote --file schema.sql`（`try_usage` の表も入ります）。
4. `npx wrangler deploy` で、Worker のアドレス（`https://kuron-live.<あなたの名前>.workers.dev`）を知る。
5. GitHub の OAuth アプリを作る（Callback URL は `<Worker のアドレス>/api/live/callback`）。Client ID を `live/wrangler.toml` の
   `GITHUB_CLIENT_ID` に入れる。
6. `npx wrangler secret put ANTHROPIC_API_KEY`、`npx wrangler secret put GITHUB_CLIENT_SECRET`、
   `npx wrangler secret put SESSION_SECRET`（32 文字以上のでたらめな文字列）。
7. もう一度 `npx wrangler deploy`。
8. Worker のアドレスを GitHub のリポジトリの変数 `KURON_TRY_API` に入れる（Settings › Secrets and variables › Actions ›
   Variables）。または `pages/try/api.txt` に書いてプッシュする。サイトが作り直され、試すページがつながります。

## 手元で確かめる

```bash
node .kuron/checks/try-site.mjs
```

サイトを組み立て、本物の Worker のコードに、台本どおりに答える代役のモデルをつないで、Chrome で端から端まで動かします。
