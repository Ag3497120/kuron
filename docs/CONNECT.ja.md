# kuron を Claude のコネクタにする（kuron connect）

Google カレンダーと同じように、Claude から kuron を呼び出せるようにします。あなたのアカウントに置く、あなた専用の kuron です。

## しくみ

| 部分 | 置き場 | すること |
|---|---|---|
| 入口 `/mcp` | Cloudflare Worker（`connect/`） | Claude に kuron の手（`lib/hands.js`）を道具として渡す |
| 舞台 | Cloudflare D1 | 1 舞台 1 行。同時の変更は、どちらも残る |
| 舞台のページ `/s/<id>` | 同じ Worker | 画面を見て押す。書いた決まりはその場で動き、判断が要る操作は Claude を待つ |
| サインイン | GitHub | `ALLOWED_GITHUB_IDS` の人だけ。空なら誰も入れない |

- **設計するのも演じるのも、話している相手の Claude です。** この Worker はモデルを呼ばず、Anthropic の鍵も持ちません。使うのは
  Claude の利用枠と、Cloudflare の枠です。
- `live/`（試すサイト）とは別の Worker です。あちらには Anthropic の鍵があるので、混ぜません。
- Mac の中の kuron にはつながりません。Mac のファイルや実装の道具（`delegate_*`）は、外から呼べないままです。
- まだ無いもの: 部品カタログの検索、音・カメラ、Mac 版との同期（`stage.kuron.json` を落として Mac 版で開けます）。

## Claude からできること

| 言うこと | 使う道具 |
|---|---|
| 「〇〇のアイデアを画面にして」 | `new_stage` → `show_preview`、`write_moves` |
| 「登録ボタンを押したらどうなる？」 | `press`（決まりが無ければ Claude が演じる） |
| 「続けて」（ページで押したあと） | `waiting_presses` |
| 「一覧は左に置いたままにして」 | `edit_page`、`define_screen` ほか |
| 「仕様書にして」 | `export_stage` |

## 置く（1 回だけ）

Mac のターミナルで、kuron のフォルダから:

```bash
bash connect/deploy.sh
```

台本が順に進めます。止まって聞くのは、Cloudflare へのサインイン、GitHub の OAuth アプリの Client ID と Client secret、あなたの
GitHub のユーザー名だけです。秘密の値は画面にもファイルにも残りません。最後に、Claude に入れる URL が出ます。

## Claude につなぐ

1. ブラウザで claude.ai を開き、**Customize › Connectors** で **Add custom connector** を押す（Team の場合は、管理者だけが
   **Organization settings › Connectors** から足せます）。
2. 台本が出した URL（`/mcp` で終わるもの）を入れる。選ぶ欄が出たら、サインインは **Sign in now**、OAuth client は
   **Use Claude's published identity**。
3. **Connect** を押し、kuron の画面で **つなぐ**、GitHub でサインインする。
4. Claude に「kuron で、〇〇の画面を作って」と話す。

## 止める・外す

- すぐ止める: `wrangler.toml` の `ALLOWED_GITHUB_IDS` を空にして `npx wrangler@4 deploy`。渡し済みの鍵も、次の呼び出しから断られます。
- 外す: Claude の Connectors から外し、`npx wrangler@4 delete`。

## 手元で確かめる

```bash
cd connect && npm install && npm test
```

Cloudflare と同じ実行環境（workerd）を手元で動かし、MCP の公式クライアントでサインインから道具の呼び出しまで通します。
GitHub と Claude の身元の文書は代役です。外へは何も送りません。
