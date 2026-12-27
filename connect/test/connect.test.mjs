import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startWorker, browser, consent, CLIENT_ID, REDIRECT } from "./worker.mjs";

let w;
before(async () => { w = await startWorker(); });
after(() => w.stop());

// MCP's own client library, signing in the way Claude does: 401 → metadata → client document → PKCE → token
function provider() {
  const kept = {};
  return { kept, redirectUrl: REDIRECT, clientMetadataUrl: CLIENT_ID, clientMetadata: { redirect_uris: [REDIRECT] },
    clientInformation: () => kept.client, saveClientInformation: (x) => { kept.client = x; }, tokens: () => kept.tokens, saveTokens: (x) => { kept.tokens = x; },
    redirectToAuthorization: (u) => { kept.url = u.href; }, saveCodeVerifier: (v) => { kept.verifier = v; }, codeVerifier: () => kept.verifier };
}
async function connected() {
  const auth = provider(), url = new URL(w.origin + "/mcp");
  await assert.rejects(new Client({ name: "t", version: "1" }).connect(new StreamableHTTPClientTransport(url, { authProvider: auth })), /Unauthorized/);
  const { r } = await consent(auth.kept.url), to = new URL(r.headers.get("location"));
  assert.equal(to.origin + to.pathname, REDIRECT);
  const transport = new StreamableHTTPClientTransport(url, { authProvider: auth });
  await transport.finishAuth(to.searchParams.get("code"));
  const client = new Client({ name: "t", version: "1" });
  await client.connect(transport);
  const call = async (name, args = {}) => { const x = await client.callTool({ name, arguments: args }); return { text: x.content[0].text, isError: !!x.isError }; };
  return { client, auth, call };
}
const COUNTER = [
  { hand: "write_brief", args: { name: "かぞえる", lang: "ja", brief: "押すと 1 ずつ増える。" } },
  { hand: "apply", args: { values: { n: 0 }, changes: [{ op: "add", collection: "log", item: { id: "a", note: "はじめ" } }] } },
  { hand: "define_screen", args: { name: "主", device: "スマホ", frame: "phone", parts: [{ kind: "metric", label: "回数", text: "{n}" }, { kind: "button", text: "足す", intent: "add one" }, { kind: "button", text: "占う", intent: "tell a fortune" }] } },
  { hand: "write_moves", args: { moves: [{ intent: "add one", rule: "1 足す", ways: [{ name: "add", when: "always", values: { n: "=num(values.n) + 1" }, reply: "{values.n} 回目の前です" }] }] } },
];
const staged = async (c) => { const id = /^stage: (\w+)/.exec((await c.call("new_stage", { name: "かぞえる", idea: "数えたい", tz: "Asia/Tokyo" })).text)[1]; const r = await c.call("show_preview", { stage: id, steps: COUNTER }); assert.equal(r.isError, false, r.text); return id; };

test("without a sign-in nothing answers, and the refusal says where to sign in", async () => {
  for (const headers of [{}, { authorization: "Bearer made-up" }]) {
    const r = await fetch(w.origin + "/mcp", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    assert.equal(r.status, 401);
    assert.match(r.headers.get("www-authenticate"), /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.doesNotMatch(await r.text(), /new_stage/);
  }
  const res = await (await fetch(w.origin + "/.well-known/oauth-protected-resource/mcp")).json();
  assert.equal(res.resource, w.origin + "/mcp");
  const as = await (await fetch(w.origin + "/.well-known/oauth-authorization-server")).json();
  assert.equal(as.client_id_metadata_document_supported, true);          // the two things Claude needs to use its own document
  assert.ok(as.token_endpoint_auth_methods_supported.includes("none"));
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"]);
  assert.equal(as.registration_endpoint, undefined);
});

test("MCP's own client signs in, lists the tools and calls them", async () => {
  const c = await connected();
  assert.equal(c.client.getServerVersion().name, "kuron");
  assert.match(c.client.getInstructions(), /new_stage/);
  const { tools } = await c.client.listTools(), names = tools.map((t) => t.name);
  for (const n of ["new_stage", "press", "overview", "define_screen", "write_moves", "export_stage"]) assert.ok(names.includes(n), n);
  for (const t of tools) { assert.ok(t.description.length <= 2048, t.name + " " + t.description.length); assert.match(t.name, /^[a-z_]{1,64}$/); }
  assert.ok(c.auth.kept.tokens.refresh_token, "a refresh token, so the connection lasts");

  const id = await staged(c);
  const r = await c.call("press", { stage: id, intent: "add one", screen: "主" });
  assert.match(r.text, /"played":"rule"/);
  assert.match((await c.call("overview", { stage: id })).text, /"n":1/);
  const judged = await c.call("press", { stage: id, intent: "tell a fortune" });
  assert.match(judged.text, /NO RULE DECIDES THIS PRESS/);
  assert.match((await c.call("export_stage", { stage: id })).text, /仕様書[\s\S]*add one[\s\S]*SPEC\.md/);
  assert.match((await c.call("list_stages")).text, new RegExp(id));
  assert.match((await c.call("hand_guide", { hand: "write_page" })).text, /data-live-style/);
  assert.equal((await c.call("define_screen", { stage: id, name: "x" })).isError, true);
  assert.equal((await c.call("overview", { stage: "0".repeat(20) })).isError, true);
});

test("a refreshed token goes on working", async () => {
  const c = await connected(), t = c.auth.kept.tokens;
  const r = await fetch(w.origin + "/oauth/token", { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: CLIENT_ID }) }), j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  const again = await fetch(w.origin + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + j.access_token }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' });
  assert.deepEqual(await again.json(), { jsonrpc: "2.0", id: 1, result: {} });
});

test("another GitHub account, another address, a refusal and a stolen link do not get in", async () => {
  const start = async () => { const a = provider(); await new Client({ name: "t", version: "1" }).connect(new StreamableHTTPClientTransport(new URL(w.origin + "/mcp"), { authProvider: a })).catch(() => {}); return a.kept.url; };
  w.github.id = 2002; w.github.login = "<b>stranger";
  try {
    const { r } = await consent(await start()), t = await r.text();
    assert.equal(r.status, 403); assert.equal(r.headers.get("location"), null); assert.match(t, /2002/); assert.doesNotMatch(t, /<b>stranger/);
  } finally { w.github.id = 1001; w.github.login = "owner"; }
  const no = await consent(await start(), { decision: "deny" });
  assert.match(no.r.headers.get("location"), /error=access_denied/);
  const u = new URL(await start()); u.searchParams.set("redirect_uri", "https://elsewhere.test/cb");
  const other = await consent(u.href);
  assert.equal(other.r.status, 400); assert.equal(other.r.headers.get("location"), null);
  const done = await consent(await start());                     // the GitHub answer replayed in another browser
  const replay = await browser().go(done.back);
  assert.equal(replay.status, 400); assert.equal(replay.headers.get("location"), null);
});

test("two changes at the same moment are both kept", async () => {
  const c = await connected(), id = await staged(c);
  await Promise.all([1, 2, 3, 4].map((i) => c.call("apply", { stage: id, changes: [{ op: "add", collection: "log", item: { note: "n" + i } }] })));
  const rows = JSON.parse((await c.call("query", { stage: id, collection: "log" })).text);
  assert.deepEqual(rows.map((x) => x.note).sort(), ["n1", "n2", "n3", "n4", "はじめ"].sort());
  assert.equal(new Set(rows.map((x) => x.id)).size, 5);
});

test("the stage's page: GitHub first, a rule plays, the rest waits for Claude", async () => {
  const c = await connected(), id = await staged(c), b = browser(), url = `${w.origin}/s/${id}`;
  assert.equal((await fetch(url + "/state")).status, 401);
  const gh = new URL((await b.go(url)).headers.get("location"));
  const back = await b.go(gh.searchParams.get("redirect_uri") + "?" + new URLSearchParams({ code: "x", state: gh.searchParams.get("state") }));
  assert.equal(back.headers.get("location"), url);
  const shown = await b.go(url);
  assert.equal(shown.status, 200); assert.match(shown.headers.get("content-security-policy"), /frame-ancestors 'none'/); assert.match(await shown.text(), /sandbox="allow-scripts"/);
  const press = (intent, origin = w.origin) => b.go(url + "/press", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ intent }) });
  assert.equal((await press("add one", "https://elsewhere.test")).status, 403);
  assert.equal((await (await press("add one")).json()).played, true);
  assert.equal((await (await press("tell a fortune")).json()).played, false);
  const s = await (await b.go(url + "/state")).json();
  assert.equal(s.stage.values.n, 1); assert.equal(s.waiting, 1);
  const waits = (await c.call("waiting_presses", { stage: id })).text; assert.match(waits, /tell a fortune/);
  const wid = +/"id":(\d+),"at"/.exec(waits)[1];
  assert.equal((await c.call("waiting_presses", { stage: id, done: [wid] })).text, "no press is waiting");
  assert.match(await (await b.go(url + "/SPEC.md")).text(), /かぞえる/);
  const file = await (await b.go(url + "/stage.kuron.json")).json(); assert.equal(file.kuron, "kuron-stage");
  // the page's sign-in opens no tools
  assert.equal((await b.go(w.origin + "/mcp", { method: "POST", body: "{}" })).status, 401);
});

test("the page's files are served as they are, and nothing of a stage is among them", async () => {
  for (const f of ["frame.html", "frame.js", "view.js", "face.js", "face.css", "parts.js", "scene3d.js"]) assert.equal((await fetch(w.origin + "/page/" + f, { redirect: "manual" })).status, 200, f);
  assert.equal((await fetch(w.origin + "/page/nothing.js")).status, 404);
});

test("taken off the list, a token already given stops working at once; an empty list lets nobody in", async () => {
  const c = await connected(), token = c.auth.kept.tokens.access_token;
  const list = () => fetch(w.origin + "/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
  assert.equal((await list()).status, 200);
  for (const others of ["10010, 7", "100"]) { await w.change({ ALLOWED_GITHUB_IDS: others }); assert.equal((await list()).status, 403, others); }
  await w.change({ ALLOWED_GITHUB_IDS: "" });
  for (const p of ["/mcp", "/", "/authorize"]) assert.equal((await fetch(w.origin + p)).status, 503);
  await w.change({ ALLOWED_GITHUB_IDS: "7, 1001" });
  assert.equal((await list()).status, 200);
});
