# kuron を試すサイト（ブラウザ版）

`https://ag3497120.github.io/kuron/try/` で、kuron for Mac と同じ画面をブラウザで試せます。設計役は
Claude Opus 5.6、舞台のボタンを演じる役（と最初の骨組み）は Claude Haiku 5.5 です。サインインは要りません。用意した
クレジットの分だけ早い者勝ちで動き、期間の外や使い切ったあとも、完成済みの見本は AI なしで触れます。

## しくみ

| 部分 | 置き場 | すること |
|---|---|---|
| ページ | GitHub Pages（`pages/try/`。`pages/build.mjs` が `app/index.html` から作る） | kuron for Mac の画面そのもの。`pages/try/host.js` が土台の代わりに、ブラウザの中で答える |
| 舞台と会話 | 訪問者のブラウザ（localStorage） | サーバーには残らない |
| モデルへの入口 | Cloudflare Worker（`live/`、live 試験と同じ Worker） | kuron のターンだけを通す、サイト全体の残りと 1 人あたりのゆるい上限 |

- 受け口は `/api/try/me` と `/api/try/messages`（`live/server/try.js`）。ページが送るのは役（`chat`・`event`・`sketch`）と
  やりとりだけです。指示文・道具・モデル・大きさは Worker が自分で付けます（`lib/web-turns.js` をページと Worker の両方が
  読む）。ログインなしで開くので、受け口をただの Opus として使われないようにするためです。
- 費用: 指示文と道具、それまでのやりとりをキャッシュから読みます（`cache_control`）。料金は `try.js` の `PRICES` にあり、
  そこにないモデルは呼びません。
- 1 回ごとに、サイト全体（`LIVE_BUDGET_USD`）と訪問者（`TRY_USER_USD`）の上限から取り置き、使った額で精算します
  （D1 の `budget`・`try_usage`・`try_holds`）。どちらも `LIVE_START` の日から数えるので、前の期間に使った額は入りません。
  途中でページを閉じられて精算できなかった取り置きは、10 分後に戻します。
- Anthropic が「残高が足りない」と答えたら、全員に「使い切りました」と見せ、30 分ごとに 1 回だけ確かめ直します（`try_state`）。
- 訪問者は、つないでいる住所（IP アドレス）から作った番号で数えます。Anthropic に送るのは、そのハッシュだけです
  （`metadata.user_id`）。同じ回線の人どうしは 1 人と数えます。

| 変えたいこと | `live/wrangler.toml` | いま |
|---|---|---|
| 期間（UTC） | `LIVE_START`・`LIVE_END` | 2027-01-12〜01-17 の日本時間の朝 9 時（仮。クレジットの期限は 1/18 19:35） |
| 全体で使う額 | `LIVE_BUDGET_USD` | $195 |
| 1 日の区切り | `LIVE_DAILY_USD` | `all`（区切らない。`auto` は残り日数で割る、数字は 1 日の額） |
| 1 人の上限（期間を通して） | `TRY_USER_USD` | $20 |
| 設計役／演じる役のモデル | `TRY_DESIGN_MODEL`・`TRY_MODEL` | Opus 5.6／Haiku 5.5 |

変えたら `cd live && npx --yes wrangler@4 deploy`。

### 完成済みの見本

`pages/try/samples/` の `.kuron.json` が、入口の「完成済みの見本」に並びます（画面の言葉と同じ言語のもの）。載るのは、すべての
ボタンに決まり（`write_moves`）がある舞台だけです。足りないものは `pages/build.mjs` が名前を出して外します。kuron for Mac の
「共有」で書き出したファイルを置けば増やせます。いまの 4 つは、`docs/breadth/2026-12-16/` の倉庫とエレベーター
（決まりを手で補ったもの）と、その言葉だけを英語にしたものです。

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

1. Anthropic の Console で、使うクレジットが Billing の Promotional credits に見えている組織を開き、このサイト用の
   ワークスペースと鍵を作って、ワークスペースに使う額の上限をかける。自動の追加購入（auto-reload）は切っておく。
2. `cd kuron/live` で `npx wrangler login`。
3. `npx wrangler d1 create kuron-live` で出た id を `live/wrangler.toml` の `database_id` に入れ、
   `npx wrangler d1 execute kuron-live --remote --file schema.sql`（足りない表だけが入ります。前からある記録は残ります）。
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
node --test test/try-site.test.js test/browser-press.test.js live/test/*.test.mjs
```

サイトを組み立て、本物の Worker のコードに、台本どおりに答える代役のモデルをつないで、端から端まで動かします（jsdom）。
