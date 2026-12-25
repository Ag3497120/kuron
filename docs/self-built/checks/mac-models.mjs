// Check (kuron for Mac): any model can be the designer or the implementer, and the web is per role.
// - A designer on this Mac runs in the same Claude Code harness, pointed at Ollama (its address, a token and the model in
//   the environment), with kuron's short preface instead of Claude Code's system prompt, no effort flag and no cost.
// - Moving between Claude and a local designer starts a new session that is given the conversation so far.
// - Web search: Claude Code's own search for a Claude designer; kuron's web hands for a local one, and only on its turns.
// - lib/web.js reads a page as text, follows redirects, refuses this Mac and the local network, and searches through
//   Claude (or Ollama's API); a local implementer's look-up goes through Ollama's tool calls; a Claude implementer may search.
// - A job started while the implementer may search carries web; the settings list Claude models for the implementer.
// claude is a stand-in and Ollama a small server in this process; no model is called.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chrome } from "./chrome.mjs";
import { macHost, until, world } from "./mac-setup.mjs";

// a page server, and a stand-in for Ollama's chat API (a look-up that searches once, then writes its notes)
let chats = 0;
const pages = createServer((req, res) => {
  if (req.url === "/moved") { res.writeHead(302, { location: "/page" }); return res.end(); }
  if (req.url === "/page") { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); return res.end("<html><head><title>見本のページ</title><style>.x{}</style></head><body><h1>見出し</h1><p>本文 &amp; 続き</p><script>no()</script></body></html>"); }
  if (req.url === "/api/chat" && req.method === "POST") {
    let b = "";
    req.on("data", (d) => (b += d));
    return req.on("end", () => {
      const j = JSON.parse(b);
      chats++;
      const searched = j.messages.some((m) => m.role === "tool");
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: searched ? { role: "assistant", content: "NOTES: the API is called widget() — " + j.messages.find((m) => m.role === "tool").content.split("\n")[0] } : { role: "assistant", content: "", tool_calls: [{ function: { name: "web_search", arguments: { query: "widget api" } } }] } }));
    });
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => pages.listen(0, "127.0.0.1", r));
const P = "http://127.0.0.1:" + pages.address().port;
process.env.KURON_OLLAMA = P;
process.env.FAKE_SEARCH = JSON.stringify([{ title: "Widget docs", url: "https://example.com/widget", snippet: "widget() makes one." }]);

const H = await macHost(world({ name: "テスト" }), { FAKE_MS: "120" }, { cloudModel: "opus", cloudEffort: "medium", skeletonModel: "" }); // no first rough shape: only the turns are counted here
const base = "http://127.0.0.1:" + H.host.port;
const api = async (path, body) => (await fetch(base + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": H.host.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
const chatCalls = () => H.calls().filter((c) => c.role === "chat");
async function turn(text, n) {
  await H.say(text);
  await until(() => chatCalls().length >= n, 10000, "turn " + n);
  await until(async () => !(await api("/api/app/state")).conversation.busy, 10000, "turn " + n + " to end");
  return chatCalls()[n - 1];
}
const arg = (a, name) => a[a.indexOf(name) + 1];
const c = await chrome({ size: "1400,1000" });
try {
  // 1. a Claude designer: Claude Code's own prompt with kuron's appended, an effort, no Ollama, no web
  let t = await turn("一つ目", 1);
  assert.equal(arg(t.args, "--model"), "opus");
  assert.ok(t.args.includes("--append-system-prompt") && !t.args.includes("--system-prompt"), "Claude Code's own prompt stays");
  assert.equal(arg(t.args, "--effort"), "medium");
  assert.equal(arg(t.args, "--tools"), "Read,Glob,Grep");
  assert.ok(t.env.base !== P && t.env.token !== "ollama", "not pointed at Ollama");
  assert.ok(t.args.includes("--session-id"));

  // 2. a designer on this Mac: Ollama's address and the model, kuron's preface, no effort, a new session given the talk so far, no cost
  await api("/api/app/settings", { cloudModel: "qwen4:35b-a3b" });
  t = await turn("二つ目", 2);
  assert.equal(arg(t.args, "--model"), "qwen4:35b-a3b");
  assert.ok(t.args.includes("--system-prompt") && !t.args.includes("--append-system-prompt"), "kuron's preface replaces Claude Code's prompt");
  assert.match(arg(t.args, "--system-prompt"), /^You run inside Claude Code's harness on a model served on this Mac/);
  assert.ok(!t.args.includes("--effort"), "no effort flag for a local model");
  assert.deepEqual(t.env, { base: P, token: "ollama", opus: "qwen4:35b-a3b" });
  assert.ok(t.args.includes("--session-id") && !t.args.includes("--resume"), "a new session when the designer moves to this Mac");
  assert.match(t.input, /EARLIER IN THIS CONVERSATION[\s\S]*PERSON: 一つ目/, "the new session is given the conversation so far");
  let s = await api("/api/app/state");
  const last = s.conversation.messages.filter((m) => m.role === "assistant").at(-1);
  assert.equal(last.usage.cost, 0, "a model on this Mac costs nothing");
  assert.equal(last.local, true);

  // 3. the web for the local designer: kuron's web hands on its turn (the same session goes on); a page is read through them
  await api("/api/app/settings", { webDesigner: true });
  process.env.KURON_WEB_ALLOW_LOCAL = "1";
  process.env.FAKE_HAND = JSON.stringify({ name: "web_fetch", args: { url: P + "/moved" } });
  t = await turn("三つ目", 3);
  const mcp = JSON.parse(arg(t.args, "--mcp-config")).mcpServers.kuron.args;
  assert.ok(mcp.includes("--web"), "the hands' server serves the web hands");
  assert.ok(arg(t.args, "--allowedTools").split(",").includes("mcp__kuron__web_search"), "and they are allowed");
  assert.equal(arg(t.args, "--tools"), "Read,Glob,Grep", "no Claude Code search for a local model");
  assert.ok(t.args.includes("--resume"), "the same session goes on while the designer stays on this Mac");
  assert.ok(!t.hand.isError, "web_fetch answered: " + JSON.stringify(t.hand));
  assert.match(t.hand.content[0].text, /見本のページ[\s\S]*\/page[\s\S]*見出し\n本文 & 続き/, "the page as text, after the redirect: " + t.hand.content[0].text);
  assert.ok(!/no\(\)|\.x\{\}/.test(t.hand.content[0].text), "without scripts and styles");

  // 4. a Claude designer with the web: Claude Code's own search, no web hands (asking for one is refused)
  await api("/api/app/settings", { cloudModel: "sonnet" });
  t = await turn("四つ目", 4);
  assert.equal(arg(t.args, "--tools"), "Read,Glob,Grep,WebSearch,WebFetch");
  assert.ok(!JSON.parse(arg(t.args, "--mcp-config")).mcpServers.kuron.args.includes("--web"));
  assert.ok(t.hand.isError && /not available here/.test(t.hand.content[0].text), "web hands are only for a designer without its own search");
  assert.ok(t.args.includes("--session-id"), "back on Claude: a new session again");
  delete process.env.FAKE_HAND;

  // 5. lib/web.js on its own
  const W = await import("../../lib/web.js");
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.50.1", "172.20.0.1", "169.254.1.1", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:192.168.1.1", "0.0.0.0"]) assert.ok(W.privateAddress(ip), ip + " is local");
  for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) assert.ok(!W.privateAddress(ip), ip + " is not local");
  delete process.env.KURON_WEB_ALLOW_LOCAL;
  await assert.rejects(W.webFetch({ url: P + "/page" }), /refused/, "this Mac is refused");
  await assert.rejects(W.webFetch({ url: "http://localhost:" + pages.address().port + "/page" }), /refused/);
  await assert.rejects(W.webFetch({ url: "file:///etc/hosts" }), /only http/);
  const found = await W.webSearch({ query: "widget api" });
  assert.equal(found.way, "claude");
  assert.deepEqual(found.results, [{ title: "Widget docs", url: "https://example.com/widget", snippet: "widget() makes one." }]);
  const searchCall = H.calls().at(-1);
  assert.equal(arg(searchCall.args, "--tools"), "WebSearch", "the search through Claude may only search");
  assert.ok(searchCall.args.includes("--strict-mcp-config"));
  // a local implementer looks up first: Ollama's tool call, the search, then its notes
  const notes = await W.localResearch("qwen4:35b-a3b", { goal: "use the widget", spec: "x", files: [{ path: "a.js" }], context: [] });
  assert.match(notes, /NOTES: the API is called widget\(\) — 1\. Widget docs/);
  assert.equal(chats, 2);

  // 6. a Claude implementer may search while it writes; a job carries web when the implementer may search
  process.env.FAKE_PLAYBOOK = JSON.stringify({ files: [] });
  const { claudeWrite } = await import("../../lib/delegate-claude.js");
  await claudeWrite("claude-opus-5-5", { goal: "g" }, null, { system: "s", web: true });
  assert.equal(arg(H.calls().at(-1).args, "--tools"), "WebSearch,WebFetch");
  await claudeWrite("claude-opus-5-5", { goal: "g" }, null, { system: "s" });
  assert.equal(arg(H.calls().at(-1).args, "--tools"), "", "no tools when the web is off");
  delete process.env.FAKE_PLAYBOOK;
  const D = await import("../../lib/delegate.js");
  const repo = mkdtempSync(join(tmpdir(), "kuron-check-models-repo-"));
  writeFileSync(join(repo, "a.js"), "export const a = 1;\n");
  mkdirSync(join(repo, ".kuron"));
  writeFileSync(join(repo, ".kuron", "checks.json"), JSON.stringify({ checks: { unit: { run: "true", timeoutSec: 10 } } }));
  const spec = { repo, goal: "g", spec: "s", files: [{ path: "a.js", create: false }], check: "unit", model: "qwen4:35b-a3b" };
  assert.equal(D.validate({ ...spec, web: true }).web, true);
  assert.equal(D.validate(spec).web, false);
  rmSync(repo, { recursive: true, force: true });

  // 7. the settings: Claude models for the implementer, the web per role
  await c.open(base + "/?token=" + H.host.token);
  await until(() => c.evaluate(`!!document.getElementById("settings-btn")`), 15000, "the page");
  await c.evaluate(`document.getElementById("settings-btn").click()`);
  await until(() => c.evaluate(`document.getElementById("settings").open`), 3000, "the settings");
  const opts = await until(() => c.evaluate(`(() => { const o = [...document.querySelector("[name=localModel]").list.options].map((x) => x.value); return o.includes("claude-opus-5-5") && o })()`), 8000, "Claude models for the implementer");
  assert.ok(opts.includes("claude-haiku-5-5") && opts.includes("claude-sonnet-5-5"));
  assert.ok(await c.evaluate(`document.querySelector("[name=webDesigner]").checked && !document.querySelector("[name=webImplementer]").checked`), "the web as saved");
  assert.ok(await c.evaluate(`[...document.getElementById("designer-models").options].some((o) => o.value === "opus")`));
  await c.evaluate(`document.querySelector("[name=webImplementer]").checked = true; document.querySelector("#settings-form [type=submit]").click()`);
  await until(async () => (await api("/api/app/state")).settings.webImplementer === true, 5000, "the implementer's web saved");
  assert.deepEqual(c.errors.filter((x) => !/favicon/.test(x)), [], "no errors in the page");
  console.log("mac-models: ok");
} finally {
  c.close();
  H.close();
  H.remove();
  pages.close();
}
process.exit(0);
