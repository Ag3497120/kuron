// Check: the factory, moved to danger-zone/factory, runs on someone else's Mac: Codex and agy are taken from the
// environment variable, else from the place on this Mac when it exists, else from PATH; the usage notes name the
// new folder; the factory still reads its state.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(root + p, "utf8").split("\n");
const one = (lines, line, what) => assert.equal(lines.filter((l) => l === line).length, 1, what + ": " + line);

const factory = read("danger-zone/factory/factory.mjs");
one(factory, 'const APP_CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";', "the Codex of the ChatGPT app");
one(factory, 'const CODEX = process.env.KURON_CODEX || (existsSync(APP_CODEX) ? APP_CODEX : "codex");', "Codex from the variable, the app, or PATH");
for (const l of ["//   node danger-zone/factory/factory.mjs packets", "//   node danger-zone/factory/factory.mjs run [--only core|field] [--match REGEX] [--limit N] [--jobs N]", "//   node danger-zone/factory/factory.mjs status | probe"]) one(factory, l, "usage note");
assert.ok(!factory.some((l) => l.includes("tools/factory")), "factory.mjs no longer names tools/factory");

const groups = read("danger-zone/factory/groups.mjs");
one(groups, '  const appAgy = join(process.getBuiltinModule("node:os").homedir(), ".gemini", "bin", "agy");', "the agy in the home folder");
one(groups, '  const agy = process.env.KURON_AGY || (process.getBuiltinModule("node:fs").existsSync(appAgy) ? appAgy : "agy");', "agy from the variable, the home folder, or PATH");

const audit = read("danger-zone/factory/audit.mjs");
one(audit, "//   node danger-zone/factory/audit.mjs [--json]", "usage note");

for (const f of ["factory.mjs", "groups.mjs", "audit.mjs"]) execFileSync(process.execPath, ["--check", root + "danger-zone/factory/" + f]);
const status = JSON.parse(execFileSync(process.execPath, [root + "danger-zone/factory/factory.mjs", "status"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }));
assert.ok(status.packets > 0, "the factory reads its state");
console.log("danger-paths: ok");
