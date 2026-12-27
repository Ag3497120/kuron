// Assembles kuron's one site for GitHub Pages (https://ag3497120.github.io/kuron/) into a folder (default _site):
//   /            pages/index.html, the top page
//   /share/      the sharing site; share/stages/index.json is made here from the .kuron.json files beside it, read
//                with web/stage-format.js (a file that is not a kuron stage is left out and named)
//   /try/        the try site: kuron for Mac's own page (app/index.html, made here with data-site="try"), its host in the
//                browser (pages/try/host.js) and the parts it uses; the Worker's address comes from KURON_TRY_API or
//                pages/try/api.txt
//   (the kuron live trial page, live/page/, is not on the site: the try site took its place and it does not share the look)
//   /kit/        the sites' shared look;  /img/  the pictures in docs/images
//   /ui/, /web/, /app/   the parts kuron for Mac draws its stage with, so the sites draw a stage exactly as the app does
// Used by .github/workflows/pages.yml and to look at the site on this computer:  node pages/build.mjs [_site]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readStage, summary, ownerOf } from "../web/stage-format.js";
import { intentsOf } from "../lib/hands.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, process.argv[2] || "_site");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const copy = (from, to) => existsSync(join(ROOT, from)) && cpSync(join(ROOT, from), join(OUT, to), { recursive: true });

copy("pages", ".");
rmSync(join(OUT, "build.mjs"), { force: true });
copy("docs/images", "img");
for (const f of ["ui/parts.js", "ui/three.min.js", "ui/regions.js", "ui/scene3d.js", "web/face.js", "web/face.css", "web/devices.js", "web/stage-format.js", "web/edit.js", "web/edit-scan.js"]) copy(f, f);
copy("app", "app");

// the try site: the app's page as it is, with its host played in the browser (host.js runs before app.js)
for (const f of ["app", "web", "ui"]) copy(f, "try/" + f);
for (const f of ["lib/web-turns.js", "lib/world-core.js", "lib/hands.js", "lib/realworld.js", "lib/prompts.js", "lib/provenance.js", "lib/skeleton.js", "lib/expr.js", "lib/moves.js"]) copy(f, "try/" + f);
rmSync(join(OUT, "try", "api.txt"), { force: true });
const api = (process.env.KURON_TRY_API || (existsSync(join(ROOT, "pages/try/api.txt")) ? readFileSync(join(ROOT, "pages/try/api.txt"), "utf8") : "")).trim().replace(/\/$/, "");
if (api && !/^https:\/\/[\w.-]+(:\d+)?$|^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(api)) throw Error("KURON_TRY_API must be an https origin: " + api);
const csp = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'${api ? " " + api : ""}; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
let page = readFileSync(join(ROOT, "app", "index.html"), "utf8");
page = page.replace('<html lang="ja">', '<html lang="ja" data-site="try">')
  .replace("<title>kuron</title>", `<title>Try kuron in your browser</title>\n<meta name="description" content="kuron for Mac's stage in your browser: describe an idea, the AI builds it and declared rules run locally. Free, no sign-in, while the trial's credits last.">\n<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="kuron-try-api" content="${api}">\n<link rel="icon" href="../img/kuron-icon.png">`)
  .replace('<script src="app/i18n-table.js"></script>', '<script src="../kit/lang.js"></script>\n<script src="app/i18n-table.js"></script>')
  .replace('<script type="module" src="app/app.js"></script>', '<script type="module" src="host.js"></script>\n<script type="module" src="app/app.js"></script>');
if (!page.includes('src="host.js"') || !page.includes('data-site="try"')) throw Error("app/index.html changed: the try site could not be made from it");
writeFileSync(join(OUT, "try", "index.html"), page);

// the try site's finished stages: they open without a model, so every press of one has a declared rule (one that has not
// is left out and named)
const samplesDir = join(OUT, "try", "samples"), samples = [], notWhole = [];
for (const f of existsSync(samplesDir) ? readdirSync(samplesDir).filter((x) => x.endsWith(".kuron.json")).sort() : []) {
  const { stage, problems } = readStage(readFileSync(join(samplesDir, f), "utf8"));
  const open = stage ? intentsOf(stage).filter((i) => !stage.moves?.[i]?.ways?.length) : [];
  if (!stage || open.length) { notWhole.push(f + ": " + (stage ? "no declared rule for " + open.join(", ") : problems.join("; "))); continue; }
  samples.push({ file: f, name: stage.name, lang: stage.lang });
}
if (existsSync(samplesDir)) writeFileSync(join(samplesDir, "index.json"), JSON.stringify({ samples, notWhole }, null, 1));

// the list of shared stages, made from the files themselves (a contributor adds only the .kuron.json)
const dir = join(OUT, "share", "stages"), list = [], skipped = [];
for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith(".kuron.json")).sort() : []) {
  const r = readStage(readFileSync(join(dir, f), "utf8"));
  if (!r.stage) { skipped.push(f + ": " + r.problems.join("; ")); continue; }
  const s = summary(r.stage);
  list.push({ file: f, name: r.stage.name, owner: ownerOf(r.meta), by: r.meta.by, credits: r.meta.credits, note: r.meta.note, made: r.meta.made, app: r.meta.app, version: r.meta.version, devices: s.devices, screens: s.screens, pages: s.pages.length });
}
list.sort((a, b) => String(b.made).localeCompare(String(a.made)));
writeFileSync(join(dir, "index.json"), JSON.stringify({ stages: list, skipped }, null, 1));
// GitHub Pages serves the folder as it is
writeFileSync(join(OUT, ".nojekyll"), "");
console.log(`site in ${OUT}: ${list.length} shared stage(s)${skipped.length ? ", left out: " + skipped.join(" / ") : ""}; ${samples.length} finished stage(s) on the try site${notWhole.length ? ", left out: " + notWhole.join(" / ") : ""}`);
