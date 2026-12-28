# あとから足すモジュール

kuron の本体は、世界（データ）・手・舞台・確かめです。どのモデルが演じ、だれが実装するかは、人が設定で選びます。**この Mac のモデル（Ollama）や高速モードの判断モデル（d1-3B）は本体ではなく、`lib/addons` に置いたモジュールです。** ファイルを置けば使え、外せば無くなります。本体のコードは、どのモジュールの名前も知りません。

カタログの「部品」（[PARTS.ja.md](PARTS.ja.md)、`lib/modules`）とは別の物です。部品は舞台や実装に使う検証済みの関数、モジュールは kuron がモデルに届くための道です。

## いまの分け方

| 所 | 中身 |
|---|---|
| 本体 | 世界と手（`world.js`・`hands.js`）、舞台、作業票と確かめ（`delegate.js`）、アプリのホスト（`lib/app/server.js`）。宣言された決まりだけで動く操作（`moves.js`・`app/fast.js` の前半）も本体で、モデルは要りません |
| 本体が直接使う道 | Claude Code、Codex CLI、各社の API（`llm.js`）、Microsoft Copilot（`copilot.js`・`m365.js`） |
| モジュール `lib/addons/ollama.js` | この Mac のモデルの全部: 1 問 1 答、手を使うターン、票を書く、書く前の調べもの、画像の説明、設計役を Claude Code の枠で動かす設定、入っているモデルの一覧、設定画面の案内 |
| モジュール `lib/addons/d1.js` | 高速モードの判断モデルの起動と問い合わせ |
| 両方が使う共通の物 | `lib/wire.js`（動きの合図、止め方、JSON の読み方、流れてくる返答の受け取り） |

全部外しても kuron は起動し、Claude のモデルはどの役でも使えます。この Mac のモデルの名前を選んだときだけ、動かす物がないと言います（`test/addons.test.js`）。

## 足し方

`lib/addons/<名前>.js` を 1 つ置き、次の形を `export default` します。何を答えるかの全部は `lib/addons.js` の先頭にあります。

```js
export default {
  id: "mlx",
  models: {
    place: "mlx", prefix: "mlx",              // 設定では mlx:<モデル名> と書く
    roles: ["implementer", "event"],          // 使える役（designer には harness も要る）
    runs: "MLX",
    chat: async ({ model, system, user, schema }) => ({ value, ms, models: [model] }),
    turn: async ({ model, system, prompt, hands, call }) => ({ text, ms, turns }),  // call(手の名前, 引数)
    write: async (model, packet, signal, { system }) => ({ reply: { files: [{ path, content }] }, tokens: { in: 0, out: 0 }, models: [model] }),
    list: async () => ["名前"], here: (name, names) => names?.includes(name), missing: async (model) => null, note: (model, names) => "…で動きます",
  },
  status: async () => ({ ok: true, name: "MLX", state: "動いています", how: "" }),  // 設定の「つなぐ」の 1 行
};
```

- 接頭辞のない名前は、これまでどおり Ollama のモジュールの物です。`openai:` など、本体が使う接頭辞は取れません。
- 読み込めないモジュールは外して、理由を記録に出します。kuron 本体と、ほかのモジュールは動き続けます。
- 試すときは、環境変数 `KURON_ADDONS` で別のフォルダを `lib/addons` の代わりにできます。
- モジュールは kuron と同じ権限で動くコードです。アプリの画面から足す口は作っていません。

## 分けなかった物

- **Claude Code・Codex・各社の API・Copilot**: 名前で道を選ぶ所がすでに 1 か所（`model-name.js`・`llm.js`）にまとまっていて、Claude Code は設計役の枠そのものです。
- **開発用の道具**（`kuron models` の測定、部品の練習と拡張、`lib/build`）: アプリの動きに入らず、Ollama を測る・使うための道具なので、そのままです。
- **`tools/d1/server.py`**: アプリの組み立て（`build.sh`）がこの場所を写すので、動かしていません。
