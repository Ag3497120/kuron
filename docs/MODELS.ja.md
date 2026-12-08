# モデルの得意な役を測る（`kuron models`）

モデルを Kuron のどの役に使うと上手くいくかを、思い込みではなく測った数字で決めます。新しいモデルが出ても、コードやそのモデル専用の指示文は足しません。測れば、選び方は数字についてきます。

```sh
node bin/kuron.js models bench inkling-2-mini      # 測って ~/.kuron/models/<モデル>.json に残す
node bin/kuron.js models list                      # 測ったモデルと、向いている役の一覧
node bin/kuron.js models best writer               # 実装役にいちばん向くモデル
```

delegate の作業票で `model: "auto"` を指定すると、`kuron models best writer` のモデルが書きます。測ったモデルがなければ、今までどおり inkling-2-mini です。

## 測るもの

| 役 | 測り方 | 向いている（good） | 使える（ok） |
|---|---|---|---|
| 実装役（writer） | 同じ作業票を、書き手だけ替えて delegate で流し、隠しテストで採点 | 隠しテスト 97% 以上 | 85% 以上 |
| 設計役（designer） | 設計役が実際に受け取った計画の依頼を送り、思考を閉じて道具を呼ぶか | 長い依頼・短い依頼とも 90% 以上 | 長い依頼で 50% 以上（Stop フック `delegate goal-hook` か短い文脈と一緒に） |

決まりはすべてのモデルに同じです（`lib/models.js` の `RULES`）。違う課題一式で測った結果どうしは比べません。

## 課題一式（手元だけに置く）

既定は `~/.kuron/bench/roles-v1`（`KURON_BENCH_SUITE` で替えられる）。中身:

- `suite.json`: 名前、実装役の課題（id と隠しテストの数）、設計役の依頼
- `writer/<id>/`: `SPEC.md`、`public.test.js`、`hidden.test.js`、`tickets.json`（作業票）
- `designer/*.json`: Anthropic の形の依頼（system・messages・tools・effort）

**公開しないでください。** 隠しテストや、実際の依頼（Claude Code の前置きを含む）が学習に入ると、良くなっていないモデルでも点が上がってしまいます。roles-v1 は、2026-12-01 の 6 課題、2026-12-04 に Opus 5.5 が書いて通った作業票 16 枚、2026-12-07 の短い計画の依頼、2026-12-08 に qwen4 が思考だけで終わった Claude Code の依頼 2 つから作りました（`~/.kuron/bench/make-roles-v1.mjs`）。

設計役の測定は、Ollama の Anthropic 互換の窓口に送ります（設計役は Claude Code から Ollama に向けて動かすため）。Claude のモデルは、設計役の測定を飛ばします。
