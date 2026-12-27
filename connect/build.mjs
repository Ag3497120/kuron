// Gathers the page's files into connect/public/page/ (kuron's own face and the two scripts here), served as they are.
//   node connect/build.mjs
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), OUT = join(HERE, "public", "page");
rmSync(join(HERE, "public"), { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const f of ["connect/page/frame.html", "connect/page/frame.js", "connect/page/view.js", "web/face.js", "web/face.css", "ui/parts.js", "ui/three.min.js", "ui/regions.js", "ui/scene3d.js", "app/i18n-table.js"]) cpSync(join(HERE, "..", f), join(OUT, f.split("/").pop()));
