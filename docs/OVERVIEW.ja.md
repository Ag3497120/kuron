# kuron の今の仕組み（2026-12-02 時点の要約）

別のセッションに kuron を説明するための要約です。詳しくは各文書（末尾）を見てください。

## ひとことで

kuron は、クラウドの設計役（Claude Code の Opus）と、この Mac のローカルモデル（Ollama の inkling-2-mini）が、「手」（道具）と検証済みの部品カタログを通して一緒にソフトを作るための層です。設計役はコードを書かずに、舞台で試作して人と詰めます。人が「これで実装して」と言うと、設計役が作業票を書き、ローカルモデルが実装し、Kuron が人の許した確かめ方で確かめます。

## 全体の流れ

1. 人が kuron for Mac でフォルダを開き、作りたいものをざっくり頼む。
2. 設計役が、これまでの kuron と同じく、アイデアをすぐ手で使えるシステムとして舞台に立ち上げる。アプリ型は世界の手（`write_brief`・`apply`・`define_screen`・`write_page`・`set_timer`）で、説明・試しのデータ・端末や役割ごとの画面・タイマーを置く。手で書くアイデアには `pen` の部品（ペンの欄。押すと線を SVG で送り、画像の部品やページの `data-svg` で見せられる）を使う。押したことはボタンを演じるモデルが同じ手で演じるので、ページは値と一覧を読み、押すたびに変わる（状態ごとの静止画面は作らない）。それ以外（仕組み・スケジューラ・信号など）は `show_scene` の表現の型（流れ・表・数値の場など）で見せる。ページどうしで共通の見た目や上部の帯は 1 つの値に書いて各ページで読み込み（`data-include`）、直しは `edit_page` で変わる部分だけを書き換える。部品は、システムが見せる値を計算できるときだけ使う（`{"expr": ...}`、人は部品の判断を舞台で切り替えられる）。
3. 人は舞台で押して使い、言葉で直してもらう（1 往復は設計役の短いターンだけ）。会話のどの時点でも、できあがったときのふるまいを確かめられる。
4. コードの直しだけの依頼（修正・作り替え・完全な仕様）では舞台を出さず、何を作るかを一言で言って待つ。
5. 人が「これで実装して」と言うと、アプリが承認された舞台を `.kuron/stage/` に書き出し（ページごとの HTML、`screens.json`、`data.json`、説明・決まり・時計・筋書きの `rules.json`、舞台を文にした `SPEC.md`）、その場所を設計役への伝言に添える。設計役はここで初めて、決まっていない判断を洗い出し、部品カタログから使える部品を探す（`parts_search`・`parts_describe`）。
6. 設計役が作業票（delegate のジョブ）を書く。1 枚は 1 ファイル・約 300 行まで（実装役が Claude のモデルなら、この上限はない）。中身は、実装する舞台のページ（context）、使う部品（parts、JavaScript なら Kuron がコードを足し、ローカルは呼ぶだけ）、満たす規則を 1 行ずつ、既存のテストにない規則のテスト（tests）。
7. ローカルモデルが実装し、Kuron が確かめる。通らなければ確かめの出力を添えてローカルに戻し（3 回まで）、それでもだめなら設計役に戻す（needs-cloud、アプリが自動で設計役に知らせる）。設計役は `delegate_update` で票を直す（3 回まで。実装役が Claude のモデルなら 10 回まで。直した版は、そのとき設定にある実装役と考える深さで書く）。
8. 通った変更だけがフォルダに残る。票が全部終わると、アプリが設計役に知らせ、設計役が全体を見直す（設定で切れる。見直しで足した票が終わるとまた知らせ、人の発言をはさまずに続くのは 5 回まで）。

## 主な部品

### kuron for Mac（デスクトップアプリ）

- `desktop/mac/`（Swift の WKWebView の殻、`build.sh` で `dist/kuron.app`）と `lib/app/server.js`（`node bin/kuron.js app`）。
- 画面は 3 列: 会話、舞台、照合と録画。上部に費用の帯（そのターンの分だけを足す）。
- 設計役は Claude Code（`claude -p`）。会話ごとに 1 つのセッションを `--resume` で続ける。指示文は `CHAT_PROMPT`（`--append-system-prompt`）、道具は MCP（`kuron hands --role chat`、名前は `mcp__kuron__…`）と Read・Glob・Grep だけ（設定の ultracode が入のターンは、読む担当を並べる Workflow・Agent も）。既定は opus・effort medium。
- 舞台の描画は `web/face.js` と `ui/parts.js`（設計役のページと動く舞台）。舞台のボタンを押すと、ボタンを演じるモデルが振る舞いを返す。
- 起動直後に部品カタログを読み、検索の索引まで作る（最初の検索で待たない）。
- 画面録画の振り分け（`lib/app/vision.js`）: 変化のないコマを外へ出さず、文字の説明だけ渡すなどの方式を選ぶ。

### 部品カタログ（`lib/modules/`）

- 族（決めどころを持つ汎用部品）25,544 個、動きで区別できた具体部品 約 5,656 万、全 1,305 分野。
- 族は JavaScript の純粋関数で、軸（判断）と選択肢、法則、例を持つ。レシピは族をつないだ流れ。
- 台帳（`catalog/ledger.json`）が、具体部品のすべてを実際に動かした確かめの記録を持つ。確かめを通った族だけがカタログに入る。
- 道具（MCP、`node bin/kuron.js modules mcp`、どの MCP の相手からでも使える）: `parts_search`、`parts_describe`、`parts_try`、`parts_extend`（近い族に選択肢を 1 つ足す。設計役が意味と例を書き、ローカルが中身を書き、Kuron が確かめて自分の部品庫 `~/.kuron/library` に登録）、`parts_submit`・`parts_register`、`parts_stats`。
- 部品の名前は `id{軸=選択肢,...}@版`。

### delegate（`lib/delegate.js`、ローカルに実装を任せる仕組み）

- 作業票: goal、spec（英語、規則を 1 行ずつ）、files（`{path, lines: "a-b"}` か `replace`、新しいファイルは `create`）、context（読むだけ）、tests（設計役が書くテスト、ローカルは変えられない）、parts（部品の名前、6 個まで）、check（確かめ方の名前）。
- ローカルモデルは、範囲の新しい全文を 1 つの JSON で返す（出力上限 8,192 トークン。切れたら「票を分けて」と設計役に戻す）。
- 確かめ方は、人がリポジトリの `.kuron/checks.json` に許したコマンドだけ（`{tests}` で票のテストを渡せる）。書き手に返すのは出力の末尾だけなので、失敗を最後にまとめる形式（`--test-reporter=spec`）を選ぶ。全文は票の置き場に残る。
- 部品を使う JavaScript の票では、Kuron が部品の検証済みのコードを関数として、票の最初の JavaScript ファイルの末尾に印付きの区切りで足す。ローカルには関数の名前・引数・ファイルだけを伝え、ローカルはそれを呼ぶ（自分では書かない）。JavaScript 以外の票では、部品の JavaScript を渡して訳させる。
- 票はリポジトリごとに作った順に 1 枚ずつ走る。前の票が設計役の答えを待つ（needs-cloud）あいだは、その票が needs-cloud になる前に作られた後の票も待つ（その時刻は `gap.at`。needs-cloud のあとに作られた票は待たない）。`delegate_stop` は needs-cloud の票も止める。他人の編集は上書きせず、通らなければ元に戻す。改訂でファイルやテストを足せる。設計役は票を作る順にまとめて出す。
- 舞台で使った部品のうち、どの票にも入っていないものは、`delegate_start` の返事で知らせる。部品の名前は票を作るときに確かめる。
- 道具: `delegate_checks`・`start`・`wait`・`update`・`diff`・`undo`・`stop`（MCP）、CLI は `node bin/kuron.js delegate …`。記録は `~/.kuron/delegate/jobs/<id>/`。

### 工場（`danger-zone/factory/`）

- カタログを大規模に作るための道具。Codex（または agy で Gemini）のセッションが族のファイルを並列に書き、確かめを通ったものだけをカタログに入れる。
- `run-until-floor.sh` で、Codex の残高が決めた下限に届くまで回す。ふだんの使い方では要らない（ふだんは使いながら `parts_extend` で足す）。

## 開発の決まり（このリポジトリ）

- コードは汎用の手と最小の顔だけを持つ。業務の判断や言葉の当てはめはコードに書かない。合わないときは手がエラーを返し、モデルが自分で直す（`CLAUDE.md`）。
- kuron 自身の変更も、設計役（Claude）が作業票と確かめ方を書き、ローカルモデルが `kuron delegate` で実装する。確かめ方は `.kuron/checks/`（git の対象外）。
- テストは `npm test`（37 件、全カタログの検査を含む）。

## よく使うコマンド

```bash
node bin/kuron.js app
```

```bash
node bin/kuron.js modules stats
```

```bash
node bin/kuron.js modules search "比例 配分 largest remainder"
```

```bash
node bin/kuron.js delegate start job.json
```

## 詳しい文書

- [DESKTOP.ja.md](DESKTOP.ja.md): kuron for Mac
- [DELEGATE.ja.md](DELEGATE.ja.md): 作業票と確かめ
- [DESIGNER.ja.md](DESIGNER.ja.md): 設計役の手順と測定
- [PARTS.ja.md](PARTS.ja.md): 部品カタログと工場
- [STORE.ja.md](STORE.ja.md): 部品の置き場と検索
- [DESIGN.md](DESIGN.md): もとの設計（手と世界）
- [../danger-zone/README.ja.md](../danger-zone/README.ja.md): 工場の回し方
