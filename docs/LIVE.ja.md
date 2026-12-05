# kuron live（期間限定のお試し）

> 2026-12-05: サイト（GitHub Pages）には、今は live のページを載せていません。同じ Worker を使う「試すサイト」（docs/TRY.ja.md）が代わりで、サイトのデザインもそちらにそろえています。live を公開するときは、`pages/build.mjs` に `live/page` の写しを戻します。

`https://ag3497120.github.io/kuron/live/` で動く、kuron の形をそのまま体験できるページです。

1. **Sonnet 5.5 が 1 回だけ設計する。** 訪問者の思いつきから、ページ（HTML と CSS、コードなし）と 3〜7 枚の作業票（関数 1 つずつの説明と検査）を作ります。費用はプロジェクトの API キー持ち。
2. **Gemini Nano が訪問者のパソコンでコードを書く。** Chrome に内蔵されたモデルが作業票ごとに関数を書き、ページの中の閉じた枠で検査します。落ちたら失敗の内容を返して書き直させます。
3. **検査に通ったコードだけが残る。** 通った関数をつないだ 1 つの HTML がその場で動き、ダウンロードもできます。

## 置き場所

| 部分 | 置き場所 | 中身 |
|---|---|---|
| ページ | GitHub Pages（`live/page/`。main に push すると `.github/workflows/pages.yml` が公開） | 画面、Nano への頼み方、閉じた枠での検査、HTML の組み立て |
| 受け口 | Cloudflare Workers（`live/`。`npx wrangler deploy` で公開） | GitHub ログイン、1 アカウント 1 回、予算の台帳（D1）、Sonnet の呼び出し、API キー |

API キーを隠して持ち、1 人 1 回を数える部分は、ファイルを配るだけの GitHub Pages では動かせないので、受け口だけを Workers に置いています。GitHub Actions を受け口に使う形は、GitHub の規約（Actions はプロジェクトの開発・試験・公開のため）に照らして灰色なので採っていません。

本サイト `kuron.pages.dev`（Cloudflare Pages、動画つき）はこれとは別で、変わりません。試用ページは `site/` の外（`live/page/`）にあるので、本サイトを上げ直しても混ざりません。

## API を使い切られないための仕組み

| 層 | 中身 | 設定 |
|---|---|---|
| GitHub ログイン | 1 アカウント 1 回。GitHub の数字の id で記録（名前を変えても同じ） | — |
| アカウントの古さ | 作成から 30 日未満は断る（使い捨てアカウント対策） | `LIVE_MIN_ACCOUNT_DAYS` |
| 期間 | 期間の外ではモデルを呼ばない | `LIVE_START` / `LIVE_END`（UTC） |
| 1 日と合計の上限 | 1 回ごとに最大額（約 $0.128）を先に予約し、終わったら実際の額で精算。予約できなければ呼ばない | `LIVE_DAILY_USD`（既定 15）/ `LIVE_BUDGET_USD`（既定 200） |
| 1 回の大きさ | 出力は最大 12,000 トークン、思いつきは 400 字まで | `LIVE_MAX_TOKENS` |
| 別モデルでの答え直し | 断られたら、そこで終わり（高いモデルで答え直さない） | `LIVE_FALLBACKS`（既定 off） |
| 端末の条件 | Gemini Nano が使えない端末では、ログインの前に止まる（API を呼ばない） | — |
| 送り元の確認 | ブラウザからの要求は、ページの住所（GitHub Pages）からのものにだけ答える（CORS と Origin の確認）。ログインは署名付きの合言葉（トークン）で、有効は 1 日 | `LIVE_ORIGIN` |
| 最後の砦 | Anthropic Console のワークスペースの利用上限 | Console で設定（必須） |

1 回あたりの実際の費用は、設計の大きさしだいで $0.04〜0.10 ほどです（Sonnet 5.5：入力 $2、出力 $10 / 100 万トークン）。既定の上限なら、1 日に 150〜300 人、合計で 2,000〜4,000 人ほどで止まります。毎日 1 日の上限（$15）まで使われても、合計（$200）に届くのは 14 日目ごろです。

Sonnet に届かなかったとき（混雑や通信の失敗）だけは回数を返し、もう一度試せます。断られた、長すぎて切れた、などで Sonnet が答えを返したときは費用が発生しているので、その 1 回を使ったことになります。

## 準備（本人の手順）

秘密の値（API キー、GitHub のクライアントシークレット、署名用の値）は、本人が自分の端末で入力してください。このリポジトリのファイルには書きません。受け口の住所が分かってから GitHub の OAuth App を作るので、この順番で進めます。

### 1. Anthropic：専用のワークスペースとキー

1. [Anthropic Console](https://console.anthropic.com/) で新しいワークスペース（例：`kuron-live`）を作る。
2. そのワークスペースに **月の利用上限**（例：$200。下の合計の上限と同じ額）を設定する。ここが本当の上限になります。
3. そのワークスペースで新しい API キーを作る。
4. 以前ほかの場所に貼ったことのあるキーは使わず、Console で無効にしておくことを勧めます。

### 2. Anthropic の SDK

`package.json` に `@anthropic-ai/sdk` 1.10.0（版は固定）が入っています。取り出したばかりのフォルダなら、kuron フォルダで一度だけ：

```bash
npm install
```

この版の SDK は API の版 `2026-10-21` を送り、キーを `Authorization: Bearer` のヘッダーで送ります。

### 3. Cloudflare D1：1 人 1 回の記録と予算の台帳

kuron/live フォルダで（初めてなら先に `npx wrangler login`）：

```bash
npx wrangler d1 create kuron-live
```

表示された `database_id` を `live/wrangler.toml` の `[[d1_databases]]` に書いてから：

```bash
npx wrangler d1 execute kuron-live --remote --file schema.sql
```

### 4. 受け口（Worker）を一度公開して住所を知る

kuron/live フォルダで：

```bash
npx wrangler deploy
```

最後に `https://kuron-live.<あなたのサブドメイン>.workers.dev` と表示されます。この住所を次の 5 と 7 で使います。この時点ではログインの設定がないので、ページは「まだ準備中」と出ます。

### 5. GitHub：OAuth App

GitHub の Settings → Developer settings → OAuth Apps → New OAuth App。

- Homepage URL：`https://ag3497120.github.io/kuron/live/`
- Authorization callback URL：`https://kuron-live.<あなたのサブドメイン>.workers.dev/api/live/callback`

作成後の **Client ID** を `live/wrangler.toml` の `GITHUB_CLIENT_ID` に書きます（公開してよい値）。**Client secret** は「Generate a new client secret」で作り、次の 6 で登録します。権限（scope）は求めません。公開プロフィールだけを読みます。

### 6. 秘密の値の登録

kuron/live フォルダで、それぞれ実行すると入力欄が出るので、値を貼ります。

```bash
npx wrangler secret put ANTHROPIC_API_KEY
```

```bash
npx wrangler secret put GITHUB_CLIENT_SECRET
```

署名用の値は乱数で作って、そのまま登録できます。

```bash
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET
```

Client ID を書いた設定を載せるため、もう一度公開します。

```bash
npx wrangler deploy
```

### 7. ページに受け口の住所を書く

`live/page/index.html` の次の行に、4 の住所を書きます（最後の `/` はなし）。

```html
<meta name="kuron-live-api" content="https://kuron-live.<あなたのサブドメイン>.workers.dev">
```

### 8. GitHub Pages で公開

1. GitHub のリポジトリの Settings → Pages → Build and deployment → Source を **GitHub Actions** にする。
2. main に push すると `.github/workflows/pages.yml` が動き、`live/page/` を `https://ag3497120.github.io/kuron/live/` に公開します。

## 設定（`live/wrangler.toml` の `[vars]`）

| 名前 | 既定 | 意味 |
|---|---|---|
| `LIVE_ORIGIN` | `https://ag3497120.github.io` | ページの送り元。ブラウザからの要求はここからのものにだけ答える |
| `LIVE_PAGE_URL` | `https://ag3497120.github.io/kuron/live/` | ログインの後に戻るページ |
| `LIVE_START` / `LIVE_END` | 2026-12-05 〜 2026-12-19（UTC） | お試しの期間 |
| `LIVE_DAILY_USD` | 15 | 1 日（UTC）の上限 |
| `LIVE_BUDGET_USD` | 200 | 期間全体の上限 |
| `LIVE_MIN_ACCOUNT_DAYS` | 30 | これより新しい GitHub アカウントは断る |
| `LIVE_MODEL` | claude-sonnet-5-5 | 設計するモデル |
| `LIVE_EFFORT` | medium | 考える深さ |
| `LIVE_MAX_TOKENS` | 12000 | 1 回の出力の上限 |
| `LIVE_FALLBACKS` | off | Sonnet が断ったときに別のモデルで答え直すサーバー側の仕組み。答え直しはそのモデルの料金（Sonnet の最大 2.5 倍）になり、この台帳では値段を数えきれないので止めています。行を消すと有効 |
| `GITHUB_CLIENT_ID` | （空） | GitHub OAuth App の Client ID |

設定を変えたら、kuron/live フォルダで `npx wrangler deploy` を実行します。

## すぐ止めたいとき

- いちばん速い：Anthropic Console でキーを無効にする（以後は「Sonnet に届かない」になり、費用は出ません）。
- 期間を閉じる：`LIVE_END` を過去の日時にして、kuron/live フォルダで `npx wrangler deploy`。

## 記録を見る

kuron/live フォルダで：

```bash
npx wrangler d1 execute kuron-live --remote --command "SELECT day, spent_micros / 1e6 AS spent_usd, reserved_micros / 1e6 AS reserved_usd FROM budget ORDER BY day"
```

```bash
npx wrangler d1 execute kuron-live --remote --command "SELECT status, COUNT(*) AS runs, SUM(cost_micros) / 1e6 AS usd FROM runs GROUP BY status"
```

## 残すもの・残さないもの

- 受け口が残す：GitHub の数字の id、使った日時、結果（done など）、トークン数と費用。
- 受け口が残さない：思いつきの文章、設計の中身、GitHub のトークン（ログインの直後に捨てます）。
- 訪問者のブラウザ（localStorage）：ログインの合言葉（1 日で切れる）と、設計の写し（もう一度 Nano で作り直すため）。
- 思いつきの文章は、設計のために 1 回だけ Anthropic の API に送られます。

## 作りの地図

```
live/worker.js                     Cloudflare Worker の入口
live/wrangler.toml                 Worker の設定（期間・上限・ページの住所・D1）
live/schema.sql                    D1 の表（runs と budget）
live/server/router.js              道の振り分け（login / callback / me / design）と CORS
live/server/auth.js                GitHub ログイン、合言葉、期間、上限、me
live/server/run.js                 設計の受け口（拒否の順番、1 人 1 回、予算の予約と精算、SSE）
live/server/store.js               D1（runs と budget）
live/server/session.js             署名、ログイン途中の state の Cookie、応答の小道具
live/server/design.js              Sonnet への依頼、費用の計算、答えの読み取り
live/server/prompt.js              設計者への指示と答えの形
live/server/model.js               Anthropic SDK の呼び出し
live/page/index.html               画面（受け口の住所は meta kuron-live-api）
live/page/app.js                   画面の配線
live/page/screens.js               表示の切り替え
live/page/client.js                受け口との通信と合言葉の保管
live/page/flow.js                  どの画面を出すか、表示の文
live/page/build.js                 作業票を順に書かせて検査する流れ
live/page/harness.js               閉じた枠での検査（検査 1 つごとに新しい枠）
live/page/nano.js                  Gemini Nano（Chrome の Prompt API）
live/page/assemble.js              Nano への頼み方、コードの点検、HTML の組み立て
live/page/sse.js                   受け口からの知らせの読み取り
live/page/prompts.js               Nano への指示と答えの形
.github/workflows/pages.yml   live/page を GitHub Pages へ公開
```

コードの部分（`live/worker.js`、`live/server` と `live/page` の .js）は、kuron の delegate でローカルモデル（inkling-2-mini）が作業票から書き、検査に通ったものです。指示文（`prompt.js` / `prompts.js`）、検査（`live/test`）、画面（`index.html`）、設定（`wrangler.toml`、公開の流れ）、この文書は Claude が書きました。

## 手元での確認

kuron フォルダで：

```bash
node --test live/test/*.test.mjs
```

Gemini Nano が使える Chrome は、Chrome 148 以降のデスクトップ（Windows 10/11、macOS 13 以降、Linux、Chromebook Plus）で、空き容量 22 GB 以上、GPU のメモリ 4 GB 超または RAM 16 GB 以上が目安です。
