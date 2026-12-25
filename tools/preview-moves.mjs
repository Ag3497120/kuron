// Pack the existing renderer and rule engine with one or more shared stages. No model, worker or web server.
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { readStage } from "../web/stage-format.js";

const files = process.argv.slice(2);
if (!files.length) throw Error("Usage: node tools/preview-moves.mjs <stage.kuron.json> [...]");
const examples = files.map((file) => {
  const { stage, meta, problems, notes } = readStage(readFileSync(file, "utf8"));
  if (!stage) throw Error(file + " " + problems.join(", "));
  for (const note of notes) console.warn(file, note);
  return { stage, meta };
});
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
// The portable modules here use named exports and import only each other.
const engine = ["lib/world-core.js", "lib/expr.js", "lib/moves.js"]
  .map((file) => read(file).replace(/^import .*;$/gm, "").replace(/^export /gm, "")).join("\n");
const runtime = ["ui/parts.js", "ui/three.min.js", "ui/regions.js", "ui/scene3d.js", "web/face.js"].map(read).join("\n");
const template = read("web/moves-preview.html");
const script = (runtime + '\n;(() => {\n"use strict";\n' + engine + "\n" +
  "const examples = " + JSON.stringify(examples).replace(/</g, "\\u003c") + ";\n" +
  template.split("<!-- runtime -->")[1] + "\n})();").replace(/<\/script/gi, "<\\/script").replace(/\r\n/g, "\n");
const hash = createHash("sha256").update(script).digest("base64");
const html = template.split("<!-- runtime -->")[0].replace("HASH", hash)
  .replace("/* face */", () => read("web/face.css")) + "<script>" + script + "</script>\n</body></html>\n";
const out = resolve("web/dist/kuron-parts.html");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(out);
