// What the designer can read: the open folder, and what the person gave it. No model is called.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arg, fake, host, temp } from "./fixtures/host.mjs";

const last = (calls) => calls().filter((x) => x.role === "chat").at(-1);
const after = (c, name) => { const i = c.args.indexOf(name) + 1, out = []; for (let k = i; k < c.args.length && !c.args[k].startsWith("--"); k++) out.push(c.args[k]); return out };

test("the designer is not let read outside the open folder: no reading tool goes unasked, and claude is told to keep reads inside", async (t) => {
  const calls = fake(t), H = await host(t);
  await H.say("hello");
  const c = calls().find((x) => x.role === "chat");
  assert.deepEqual(arg(c, "--allowedTools").split(",").filter((x) => !x.startsWith("mcp__kuron__")), [], "a bare Read, Glob or Grep there reads the whole Mac");
  assert.equal(JSON.parse(arg(c, "--settings")).permissions.blockReadsOutsideWorkingDirectories, true);
  assert.equal(arg(c, "--permission-mode"), "default");
  assert.deepEqual(after(c, "--add-dir"), [H.repo]);
  assert.match(arg(c, "--append-system-prompt"), /nothing else on the Mac can be read/);
});

test("a folder the person adds is read from the next turn on, a file stands for its folder, and it can be taken away", async (t) => {
  const calls = fake(t), H = await host(t), other = realpathSync(temp(t, "other"));
  writeFileSync(join(other, "plan.md"), "x");
  mkdirSync(join(H.repo, "sub"));
  assert.match((await H.api("reads", { add: join(other, "gone") })).error, /フォルダが見つかりません/);
  assert.match((await H.api("reads", { add: "plan.md" })).error, /フォルダが見つかりません/, "no path that depends on where kuron runs");
  assert.match((await H.api("reads", { add: join(H.repo, "sub") })).error, /もう読めます/);
  assert.deepEqual(await H.api("reads", { add: join(other, "plan.md") }), { reads: [other] });
  assert.deepEqual(await H.api("reads", { add: other }), { reads: [other] }, "once");
  await H.say("hello");
  assert.deepEqual(after(last(calls), "--add-dir"), [H.repo, other]);
  assert.deepEqual((await H.state()).conversation.reads, [other]);
  await H.again();
  assert.deepEqual((await H.state()).conversation.reads, [other], "kept with the conversation");
  assert.deepEqual(await H.api("reads", { remove: other }), { reads: [] });
  await H.say("again");
  assert.deepEqual(after(last(calls), "--add-dir"), [H.repo]);
});

test("a file of any kind given with a message is copied beside the pictures and named to the designer; what is no file is refused", async (t) => {
  const calls = fake(t), H = await host(t), data = (s) => "data:application/octet-stream;base64," + Buffer.from(s).toString("base64");
  assert.match((await H.api("send", { text: "x", files: [{ name: "empty.txt", data: "data:text/plain;base64," }] })).error, /「empty\.txt」は空か/);
  assert.match((await H.api("send", { text: "x", files: Array(7).fill({ name: "a", data: data("a") }) })).error, /6 件まで/);
  assert.equal((await H.state()).conversation.messages.length, 0, "nothing was sent");
  await H.say("これを見て", { files: [{ name: "../../仕様 1.md", data: data("# 仕様\n") }] });
  const said = (await H.state()).conversation.messages[0], [f] = said.files;
  assert.equal(f.name, "仕様 1.md");
  assert.match(f.path, /^\.kuron\/attachments\/[^/]+$/);
  assert.equal(readFileSync(join(H.repo, f.path), "utf8"), "# 仕様\n");
  assert.ok(last(calls).input.includes(f.path) && last(calls).input.includes("これを見て"));
  // with no words, the files are the message
  await H.say("", { files: [{ name: "b.csv", data: data("1,2") }] });
  assert.match(last(calls).input, /b\.csv \(3 bytes\)/);
});

test("a link inside the folder does not make an added folder of what it points to", async (t) => {
  fake(t);
  const H = await host(t), secret = realpathSync(temp(t, "secret"));
  symlinkSync(secret, join(H.repo, "link"));
  assert.deepEqual(await H.api("reads", { add: join(H.repo, "link") }), { reads: [secret] }, "the real place is what the person sees and lets it read");
  assert.ok(existsSync(join(H.repo, "link")));
});
