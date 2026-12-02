// Check: when a job needs the designer, the app's notice (lib/app/server.js) also says that the jobs started after it
// wait until it passes or is stopped with delegate_stop.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../lib/app/server.js", import.meta.url), "utf8");
const line = src.split("\n").find((l) => l.includes("kuronSays(c, `実装の単位「${j.goal}」"));
assert.ok(line, "the needs-cloud notice is still where it was");
assert.ok(line.includes("必要なら delegate_update で仕様を直してください。このあとに出した実装の単位は、これが通るか delegate_stop で止めるまで待ちます。`"), "the notice ends with the new sentence: " + line.slice(-160));
console.log("hold-notice: ok");
