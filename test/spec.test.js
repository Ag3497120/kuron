import { test } from "node:test";
import assert from "node:assert/strict";
import { specOf } from "../lib/spec.js";

test("the spec says each screen, each action with its declared rule, the data and what the designer added", () => {
  const data = {
    name: "在庫", lang: "ja", brief: "入荷で数が増える。", sources: [{ rule: "入荷で増える", from: "said: 入荷で数が増え" }],
    screens: [{ name: "倉庫", device: "PC", frame: "desktop", parts: [{ kind: "button", label: "入荷", intent: "入荷", from: "said: 入荷" }, { kind: "badge", text: "{verify}", from: "added: 結果を見せるため" }] }],
    collections: { items: [{ sku: "A", qty: 3 }] }, values: { verify: "" },
    moves: { 入荷: { rule: "qty を足す", ways: [{ name: "add", if: "=num(inputs.qty) > 0", changes: [{ op: "update", collection: "items", id: "{inputs.sku}", set: { qty: "=item.qty + num(inputs.qty)" } }], reply: "入荷しました" }] } },
  };
  const md = specOf(data, { said: ["入荷で数が増える倉庫"] });
  for (const s of ["# 在庫 — 仕様書", "## 画面", "button: 入荷 → **入荷**", "### 入荷", "決まり: qty を足す", "=num(inputs.qty) > 0", "**items** (1) — 項目: sku, qty", "## 設計役が自分で足したもの", "> 入荷で数が増える倉庫"]) assert.ok(md.includes(s), s);
});
