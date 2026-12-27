// The stage's page: the person sees the stage Claude made and presses it. Declared rules play here with no model; a press
// that needs judgement waits for Claude (waiting_presses). The stage itself is drawn in a sandboxed frame with no origin
// of its own (connect/page/frame.html), so nothing a stage holds can reach this site or its sign-in.
import { stageOf } from "../../web/stage-format.js";
import { specOf } from "../../lib/spec.js";
import { listStages, openStage, withStage, addWaiting, listWaiting } from "./store.js";
import { pressed } from "./tools.js";
import { page, viewer, viewLogin } from "./signin.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NO_STORE = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const json = (status, o) => Response.json(o, { status, headers: NO_STORE });
const CSP = "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export async function view(request, env) {
  const url = new URL(request.url), who = await viewer(request, env);
  const m = /^\/s\/([0-9a-f]{20})(?:\/(state|press|SPEC\.md|stage\.kuron\.json))?$/.exec(url.pathname);
  if (url.pathname !== "/" && !m) return page(404, "ありません", "");
  const [, id, what] = m || [];
  if (!who) return what === "state" || what === "press" ? json(401, { error: "sign-in" }) : request.method === "GET" ? viewLogin(request, env, id ? "/s/" + id : "/") : json(405, { error: "method" });
  if (request.method !== (what === "press" ? "POST" : "GET")) return json(405, { error: "method" });

  if (!id) {
    const list = await listStages(env.DB, who.id);
    return page(200, "kuron の舞台", list.length ? `<ul>${list.map((s) => `<li><a href="/s/${s.id}">${esc(s.name)}</a></li>`).join("")}</ul>` : "<p>まだ舞台がありません。Claude に、作りたいものを話してください。</p>");
  }
  let stage;
  try { stage = await openStage(env.DB, who.id, id); } catch { return what ? json(404, { error: "not-found" }) : page(404, "その舞台はありません", ""); }
  const data = stage.world.data;
  if (what === "state") return json(200, { version: stage.version, stage: stageOf(data), waiting: (await listWaiting(env.DB, id)).length });
  if (what === "SPEC.md") return new Response(specOf(data), { headers: { ...NO_STORE, "content-type": "text/markdown; charset=utf-8", "content-disposition": 'attachment; filename="SPEC.md"' } });
  if (what === "stage.kuron.json") return new Response(JSON.stringify(stageOf(data, { app: "kuron connect" }), null, 1), { headers: { ...NO_STORE, "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="stage.kuron.json"' } });
  if (what === "press") {
    // only this page's own script: another site's form or fetch carries another Origin
    if (request.headers.get("origin") !== url.origin) return json(403, { error: "origin" });
    let b;
    try { const raw = await request.text(); if (raw.length > 200_000) return json(413, { error: "too-large" }); b = JSON.parse(raw); } catch { return json(400, { error: "bad-request" }); }
    if (typeof b?.intent !== "string" || !b.intent) return json(400, { error: "bad-request" });
    const plain = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);
    const ev = { intent: b.intent.slice(0, 400), screen: typeof b.screen === "string" ? b.screen.slice(0, 200) : undefined, item: plain(b.item), inputs: plain(b.inputs) || {} };
    try {
      const now = new Date(), r = await withStage(env.DB, who.id, id, now, (world) => pressed(world, ev, now));
      if (r) return json(200, { played: true, reply: JSON.parse(r.content[0].text).reply });
      await addWaiting(env.DB, id, ev, now);
      return json(200, { played: false });
    } catch (e) { return json(409, { error: String(e.message || e) }); }
  }
  const headers = new Headers({ "content-type": "text/html; charset=utf-8", "content-security-policy": CSP, "referrer-policy": "no-referrer", ...NO_STORE });
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(data.name || "kuron")}</title><style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column;font:14px/1.6 system-ui,sans-serif;background:#f1f4f6;color:#17232c}header{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:10px 14px;background:#fff;border-bottom:1px solid #d7dee4}header b{font-size:16px}header a{color:#124f49}#say{flex:1;min-width:12rem}iframe{flex:1;border:0;width:100%}</style><header><b>${esc(data.name || "kuron")}</b><span id="say" role="status"></span><a href="/s/${id}/SPEC.md">仕様書</a><a href="/s/${id}/stage.kuron.json">kuron 形式</a><a href="/">一覧</a></header><iframe id="stage" title="舞台" sandbox="allow-scripts" src="/page/frame.html"></iframe><script src="/page/view.js"></script>`, { headers });
}
