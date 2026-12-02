# 危ない場所（danger zone）

kuron を使うだけなら、ここにあるものは要りません。ここには、部品カタログを大規模に作る工場が置いてあります。誰でも回せるようにしてありますが、次の理由で危ないので、ふだん使うものとは分けています。

## なぜ危ないか

- **費用:** 自分のサブスク（Codex、Gemini）のクレジットを、1 回の波で数千使います。作者は 2026-12-01〜02 の 2 つの波で、約 2 万クレジットを使いました。5 時間と 1 週間の使用上限も使い切ります。
- **長い時間:** 数時間から十数時間、Mac を起こしたまま回します。
- **規約:** サブスクのモデルを、自動で長時間回します。各サービスの利用規約と使用上限は、自分で確かめてください。生成した部品をモデルの学習に使う用途は、「競合するモデルの開発に出力を使わない」という条項にかかりえます。
- **カタログを書き換える:** 確かめを通った部品だけが `lib/modules/catalog` に入りますが、量が大きくなります（いま約 260 MB）。GitHub へは、一度に大量にプッシュしないでください（作者のアカウントが一時止められたことがあります）。
- **意味までは確かめない:** 工場の確かめは、具体部品のすべてを実際に動かし、法則・例・動きの区別を見ます。説明どおりの意味かまでは見ません。`audit.mjs` で、人が見るための数字を出せます。

## ふだんの使い方との違い

ふだんは、使っている最中に、近い部品へ選択肢を 1 つ足していきます（`parts_extend`）。安いプランとローカルモデルで足ります。足した部品は自分の部品庫（`~/.kuron/library`）にたまります。工場は、その土台になる汎用部品とレシピを、まとめて作るためのものです。

## 要るもの

- Node.js 20 以上と、この kuron の写し
- 書き手: Codex CLI（ChatGPT のサブスク）か、agy（Gemini）
- 書き手の置き場所: `KURON_CODEX`・`KURON_AGY` で指定します。指定がなければ、ChatGPT アプリの中の Codex と `~/.gemini/bin/agy` を探し、それもなければ PATH の `codex`・`agy` を使います。
- 作業場所: `KURON_FACTORY_DIR`（既定は `~/.kuron/factory`）

## 回し方（はじめは少なく）

```bash
node danger-zone/factory/factory.mjs packets
```

```bash
node danger-zone/factory/factory.mjs probe
```

```bash
node danger-zone/factory/factory.mjs run --limit 2 --jobs 1 --credit-cap 20
```

```bash
danger-zone/factory/run-until-floor.sh 3000 --jobs 4 --attempts 2
```

```bash
node danger-zone/factory/factory.mjs status
```

```bash
node danger-zone/factory/audit.mjs
```

1. `packets`: 作業票の一覧です。
2. `probe`: Codex に小さな依頼を 1 つ送り、残高と上限を読みます（agy では使えません。agy で回すときは `--author agy --model gemini-4-neon-high` を付け、`--limit` で数を絞ってください）。
3. `run`: はじめは数を絞って試します。`--credit-cap` は予算で、使った分と走っている分が収まるときだけ、次のセッションを始めます。
4. `run-until-floor.sh`: 残高が決めた下限に届くまで回します。
5. `status`: 受け入れた票、失敗した票、走っている票を数えます。
6. `audit.mjs`: 族の深さ、軸の出どころ、法則の中身、重複を見ます。

止めるときは Ctrl-C です。途中の票は次の `run` でやり直され、受け入れ済みの部品は消えません。

## 結果を共有するには

受け入れた族のファイル（`lib/modules/catalog/...`）と台帳（`ledger.json`）の差分を、小さく分けてプルリクエストにします。受け取る側は、全カタログの検査を含む `npm test` で確かめ直します。工場の手引き（`guide.mjs`）と作業票の型（`briefs/`）も、ここにあります。仕組みの詳しい説明は [docs/PARTS.ja.md](../docs/PARTS.ja.md) にあります。
