// Check, in Chrome: inside the stage (#view-area), app/i18n.js translates the frame's own words (kuron's messages and
// the views' labels: .stage-empty, .v-computed, .v-error, .v-empty, .v-value-label, the caption of .v-trans), now and
// when they are added later, but never what the designer put on the stage (here a button and a state label whose texts
// are in the words table).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const K = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "kuron-check-i18n-stage-"));
const file = join(dir, "stage.html");
writeFileSync(
  file,
  `<!doctype html><meta charset="utf-8">
<script src="file://${K}app/i18n-table.js"></script><script src="file://${K}app/i18n.js"></script>
<body>
<div id="view-area">
<div class="v-empty" id="empty">この型のデータがまだありません</div>
<div class="v-error" id="error">描けませんでした: bad data</div>
<div class="v-computed" id="computed">このデータは部品から kuron が計算しています（判断を替えてもクラウドは呼びません）</div>
<div class="v-value"><div class="v-value-label" id="label">値</div><div class="v-value-num">42</div></div>
<table class="v-table v-trans"><caption id="caption">遷移</caption><tr><td><span id="cell">待ち</span></td></tr></table>
<div class="v-state" id="state">待ち</div>
<div class="screens"><button id="button" type="button">送る</button></div>
</div>
</body>`,
);
const c = await chrome();
try {
  await c.open(file);
  await c.evaluate(`localStorage.setItem("kuron.lang", "en")`);
  await c.open(file);
  const got = await c.evaluate(`(async () => {
    const area = document.getElementById("view-area");
    const later = document.createElement("div"); later.className = "stage-empty"; later.id = "later";
    later.textContent = "まだ舞台は空です。左の会話で作りたいものを伝えると、AI が部品を組み合わせてここで演じます。アプリの画面だけでなく、AI の内部・通信・状態・構造・波形・空間なども、それぞれに合う型で表示します。";
    area.append(later);
    const mine = document.createElement("div"); mine.className = "v-state"; mine.id = "mine"; mine.textContent = "完成"; area.append(mine);
    await new Promise((ok) => setTimeout(ok, 100));
    const $ = (id) => document.getElementById(id).textContent;
    return { empty: $("empty"), error: $("error"), computed: $("computed"), label: $("label"), caption: $("caption"), cell: $("cell"), state: $("state"), button: $("button"), later: $("later"), mine: $("mine") };
  })()`);
  assert.deepEqual(got, {
    empty: "No data for this view yet",
    error: "Couldn't draw: bad data",
    computed: "kuron computes this data from parts (switching decisions never calls the cloud)",
    label: "Value",
    caption: "Transitions",
    cell: "待ち",
    state: "待ち",
    button: "送る",
    later: "The stage is empty. Tell the conversation on the left what you want, and the AI plays it here: app screens, and also AI internals, protocols, states, structures, waves and spaces, each in a view that fits.",
    mine: "完成",
  });
  assert.deepEqual(c.errors, [], "no errors on the page");
  console.log("i18n-stage: ok");
} finally {
  c.close();
  rmSync(dir, { recursive: true, force: true });
}
