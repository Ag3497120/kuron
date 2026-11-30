import { readFileSync } from "node:fs";

const asset = (path) => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

export function appPage(design, sources) {
  const data = JSON.stringify({ design, sources: sources ? Object.fromEntries(sources) : null }).replaceAll(
    "<",
    "\\u003c",
  );
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; img-src data:">
<title>Kuron</title><style>${asset("web/face.css")}
*{box-sizing:border-box}body{margin:0;background:#f5f4ee;color:#262b2a;font:16px system-ui}main{max-width:980px;margin:4vh auto;padding:22px}header{display:flex;align-items:baseline;gap:20px;flex-wrap:wrap}h1{font-size:clamp(24px,4vw,40px);margin:0}header span{color:#485951}nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:20px 0}select,button{font:inherit}#status{min-height:1.6em}#stage{justify-content:flex-start}</style>
<main><header><h1></h1><span id="mode"></span></header><nav><select aria-label="操作例"></select><button id="step">次の操作例</button><button id="reset">最初に戻る</button></nav><p id="status" role="status"></p><div id="stage" class="kface"></div></main>
<script type="application/json" id="contract">${data}</script><script>${asset("web/face.js")}</script><script>${asset("lib/build/player.js")}</script></html>`;
}
