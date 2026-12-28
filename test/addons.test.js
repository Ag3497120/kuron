// What is added to kuron stands beside it: the core runs without any module, and a new way to a model is one file.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { temp } from "./fixtures/host.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// another kuron, with these modules in place of its own; what `code` prints as JSON
const kuron = (dir, code, more = {}) => {
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: ROOT, encoding: "utf8", timeout: 60000, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, KURON_ADDONS: dir, KURON_OLLAMA: "http://127.0.0.1:1", ...more } });
  return JSON.parse(out.trim().split("\n").at(-1));
};

test("the core names no module: only the registry is imported, and the models of this Mac are reached in one file of the app", () => {
  const files = ["lib", "lib/app"].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith(".js")).map((f) => d + "/" + f));
  for (const f of files) assert.doesNotMatch(readFileSync(join(ROOT, f), "utf8"), /(from|import\()\s*"[^"]*addons\//, f);
  for (const f of ["lib/llm.js", "lib/agent.js", "lib/delegate.js", "lib/app/server.js", "lib/app/vision.js", "lib/app/fast.js"])
    assert.doesNotMatch(readFileSync(join(ROOT, f), "utf8"), /\/api\/(chat|tags)|tools", "d1"/, f);
});

test("with no module at all kuron starts, Claude keeps every role, and a name for this Mac says that nothing here runs it", (t) => {
  const dir = temp(t, "none"), home = temp(t, "home");
  const r = kuron(dir, `
    import { serveApp } from "./lib/app/server.js"; import { usable } from "./lib/model-name.js"; import { chat, missingFor, models } from "./lib/llm.js";
    const up = await serveApp({ port: 0, folder: ${JSON.stringify(temp(t, "repo"))} }), get = async (p) => (await fetch("http://127.0.0.1:" + up.port + "/api/app/" + p, { headers: { "x-kuron-token": up.token } })).json();
    const roles = ["designer", "implementer", "event", "vision"], S = await get("state"), c = await get("connections"), m = await get("models");
    console.log(JSON.stringify({ claude: roles.map((x) => usable(x, "opus")), here: roles.map((x) => usable(x, "qwen3.5:4b")), decider: S.decider, vision: S.settings.visionModel, modules: c.modules, local: m.local,
      models: await models(), missing: await missingFor("qwen3.5:4b"), chat: await chat({ model: "qwen3.5:4b", user: "x" }).catch((e) => e.message) }));
    up.close(); process.exit(0);`, { KURON_APP_DIR: join(home, "app"), KURON_DELEGATE_DIR: join(home, "jobs"), KURON_CLAUDE: join(ROOT, "test/fixtures/fake-claude.mjs") });
  assert.deepEqual([r.claude, r.here], [[true, true, true, true], [false, false, false, false]]);
  assert.deepEqual([r.decider, r.modules, r.local, r.models], [false, [], [], null]);
  assert.match(r.vision, /^claude-/, "no role starts with a model nothing here runs");
  assert.match(r.missing + r.chat, /nothing here runs "qwen3\.5:4b"/);
});

const TOY = `export default { id: "toy", models: { place: "toy", prefix: "toy", roles: ["implementer", "event"], runs: "Toy",
  chat: async ({ model, user }) => ({ value: model + " heard " + user, ms: 1, models: [model] }),
  turn: async ({ model, call }) => ({ text: model + ": " + await call("overview", {}), ms: 1, turns: 1 }),
  write: async (model, p) => ({ reply: { files: [{ path: "a.mjs", content: "export const by = " + JSON.stringify(model) + ";\\n" }] }, tokens: { in: 1, out: 1 }, models: [model] }),
  list: async () => ["one"], here: (n, have) => have.includes(n), missing: async () => null, note: () => "toy" },
  status: async () => ({ ok: true, name: "Toy", state: "on", how: "" }) };`;

test("a new way to a model is one file: its prefix names it, it answers, writes a job, and only in the roles it takes", (t) => {
  const dir = temp(t, "toy"), repo = temp(t, "repo");
  writeFileSync(join(dir, "toy.js"), TOY);
  const r = kuron(dir, `
    import { chat, provider } from "./lib/llm.js"; import { usable, placeOf } from "./lib/model-name.js"; import * as D from "./lib/delegate.js";
    D.allowCheck(${JSON.stringify(repo)}, "unit", "node a.mjs", 20);
    const j = D.createJob({ repo: ${JSON.stringify(repo)}, goal: "one", spec: "s", files: [{ path: "a.mjs", create: true }], check: "unit", model: "Toy:one" });
    await D.runJob(j.id, { poll: 20 });
    console.log(JSON.stringify({ at: provider("toy:one"), ollama: placeOf("one"), said: (await chat({ model: "toy:one", user: "hi" })).value, roles: ["designer", "implementer", "event", "vision"].map((x) => usable(x, "toy:one")), job: D.status(j.id).state, model: D.readJob(j.id).model }));
    process.exit(0);`, { KURON_DELEGATE_DIR: temp(t, "jobs") });
  assert.deepEqual(r, { at: { kind: "toy", model: "one" }, ollama: "ollama", said: "one heard hi", roles: [false, true, true, false], job: "passed", model: "toy:one" });
  assert.equal(readFileSync(join(repo, "a.mjs"), "utf8"), 'export const by = "one";\n');
});

test("a module that cannot be used is left out and said, and the others go on", (t) => {
  const dir = temp(t, "bad");
  writeFileSync(join(dir, "a.js"), "export default {");
  writeFileSync(join(dir, "b.js"), `export default { id: "b", models: { place: "b", prefix: "b", roles: [], chat() {} } };`);
  writeFileSync(join(dir, "c.js"), TOY.replace('prefix: "toy"', 'prefix: "openai"'));
  writeFileSync(join(dir, "d.js"), TOY.replace('"implementer", "event"', '"designer"').replace('id: "toy"', 'id: "d"'));
  copyFileSync(join(ROOT, "lib/addons/d1.js"), join(dir, "e.js"));
  const r = kuron(dir, `import { modules, broken } from "./lib/addons.js"; console.log(JSON.stringify([modules.map((m) => m.id), broken]));`);
  assert.deepEqual(r[0], ["d1"]);
  assert.deepEqual(r[1].map((x) => x.file), ["a.js", "b.js", "c.js", "d.js"]);
  assert.match(r[1].map((x) => x.error).join("\n"), /lack turn, write[\s\S]*"openai:" cannot be taken[\s\S]*lack harness/);
});
