// kuron on its website (the try site). The page is kuron for Mac's own (app/), and this file plays its host: every
// /api/app/... call the page makes is answered here, in the browser. The world and the conversations are kept in this
// browser only (localStorage). Declared rules run locally. The designer and remaining presses use Claude Haiku 5.5, reached
// through kuron's Worker (live/server/try.js): no sign-in; it answers in the countries where Claude is offered, with caps
// on what each visitor and the whole site spend.
// The hands are kuron's own (lib/hands.js), so a stage behaves as it does in the app. What needs kuron for Mac (folders,
// implementing with a model on the Mac, the screen recorder, Ollama, the parts catalog, web search) is not here: a stage
// can be written as a kuron file and opened in kuron for Mac.
import { WorldCore } from "./lib/world-core.js";
import { playDeclared } from "./lib/moves.js";
import { HANDS, handsFor, shapeProblems, VIEW_TYPES } from "./lib/hands.js";
import { check as checkSources, report as sourcesReport } from "./lib/provenance.js";
import { SKELETON_PROMPT, SKELETON_SCHEMA, normalize as normalizeSkeleton, emptyStage } from "./lib/skeleton.js";
import { ROLE_PROMPTS, contextText, SHARED_PROMPT, ORIGIN_PROMPT } from "./lib/prompts.js";
import { stageOf, readStage, summary, ownerOf } from "./web/stage-format.js";

const MODEL = "claude-haiku-5-5";
const API = (document.querySelector('meta[name="kuron-try-api"]')?.content || "").replace(/\/$/, "");
const SHARE_SITE = new URL("../share/", location.href).href;
const realFetch = window.fetch.bind(window);
const RealEventSource = window.EventSource;

/* ---------- what this browser keeps ---------- */
const KEY = "kuron.try.";
const load = (k, d) => { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const keep = (k, v) => { try { v === null ? localStorage.removeItem(KEY + k) : localStorage.setItem(KEY + k, JSON.stringify(v)); return true; } catch { send({ type: "fast", phase: "error", error: "このブラウザの保存領域がいっぱいです。古い会話を消してください" }); return false; } };
const newId = () => Date.now().toString(36) + Math.random().toString(16).slice(2, 6);
const now = () => new Date().toISOString();

// the sign-in of an earlier version is not used any more
try { localStorage.removeItem("kuron.try.token"); } catch {}
if (/(?:^|[#&])s=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);

/* ---------- live events (the page's EventSource) ---------- */
const sources = new Set();
class HostEvents {
  constructor(url) { this.url = String(url); this.readyState = 1; this.onmessage = null; this.onerror = null; sources.add(this); setTimeout(() => this.emit({ type: "hello" }), 0); }
  emit(ev) { try { this.onmessage?.({ data: JSON.stringify(ev) }); } catch (e) { console.error(e); } }
  addEventListener(type, f) { if (type === "message") this.onmessage = f; }
  close() { this.readyState = 2; sources.delete(this); }
}
window.EventSource = function (url, opts) { return String(url).includes("/api/app/events") ? new HostEvents(url) : new RealEventSource(url, opts); };
const send = (ev) => { for (const s of sources) s.emit(ev); };

/* ---------- the model, through kuron's Worker ---------- */
const ERRORS = { region: "この国・地域からは使えません（Claude が提供されている国と地域だけで動きます）", closed: "試せる期間の外です", budget: "このサイト全体の今日の上限に達しました。明日またお試しください", "user-budget": "今日あなたが使える分を使い切りました。明日またお試しください", refused: "この内容には答えられません（安全のための判定）", "too-large": "一度に送る内容が大きすぎます", "bad-request": "送り方が正しくありません" };
async function model(body, signal) {
  if (!API) throw Error("試すサイトのサーバーがまだ用意されていません（準備中）");
  const r = await realFetch(API + "/api/try/messages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal });
  const j = await r.json().catch(() => ({}));
  if (j.error === "region") gate("try.region");
  if (!r.ok) throw Error(ERRORS[j.error] || j.error || "サーバーが " + r.status + " を返しました");
  return j; // { content, stop_reason, usage, cost }
}

/* ---------- conversations and their worlds ---------- */
let conv = null, world = null;
const list = () => load("convs", []);
const convOf = (id) => load("conv." + id, null);
function saveConv(c = conv) {
  if (!c) return;
  c.updated = now();
  keep("conv." + c.id, c);
  const ids = list();
  if (!ids.includes(c.id)) keep("convs", [c.id, ...ids]);
}
let saveTimer = null;
function openConversation(id) {
  const c = convOf(id);
  if (!c) throw Error("会話が見つかりません");
  conv = c;
  keep("current", id);
  // each world is kept under its own conversation, even when a late press changes it after another one was opened
  world = new WorldCore(load("world." + id, null), (data) => { clearTimeout(saveTimer); saveTimer = setTimeout(() => keep("world." + id, data), 200); });
  world.on((what) => send({ type: "world", what }));
  send({ type: "conversation" });
}
function newConversation(extra = {}) {
  const id = newId();
  const c = { id, title: "新しい会話", created: now(), messages: [], usage: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, turns: 0, cost: 0 }, ...extra };
  saveConv(c);
  openConversation(id);
  return c;
}
function removeConversation(id) {
  keep("conv." + id, null);
  keep("world." + id, null);
  keep("convs", list().filter((x) => x !== id));
  if (conv?.id === id) { const next = list()[0]; next ? openConversation(next) : newConversation(); }
}

/* ---------- the designer (Haiku 5.5): one turn of tool calls with kuron's hands ---------- */
const WEB_PROMPT = `You are the designer inside kuron's web version, where people try kuron. The person describes an idea; you make it exist on the stage as a system they can use by hand right now, through your hands (tools). Never write implementation code: everything on the stage happens through the hands, and declared rules and the system model play presses through the same hands, so nothing on the stage is a picture of a state.
- First decide what it is to the person using it (a tool for work, a game, a board, a map, an instrument, something else) and choose the face that fits: ordinary parts for records and queues; a page in your own HTML and CSS (write_page and a page part) when the look and layout are part of the idea; a drawing that can be touched (draw); a stage of moving bodies (set_stage) for what must answer many times a second; a 3D world drawn on the GPU in real time (set_scene and a part of kind scene) when the idea is a place to see or move through. Then: write_brief (the name, the language, and what the system does for each intent, including judgements ordinary code could not make); apply (the collections with realistic test data, so it can be tried at once); define_screen (a screen for each device or role, only what the core needs; buttons carry intents in plain words); set_timer when time passing matters. Show the first screen early, then write_moves for intents the brief decides, with = expressions and mutually exclusive conditions. Pages name values in braces and list collections with templates, so they follow the world as presses change it.
- When the person asks for a change, make it through the hands and keep everything else as it is. Write what several pages share once with write_page into a value of its own and include it with <div data-include="that value"></div>; change a written page with edit_page instead of writing it again.
- Systems that are not apps (AI internals, protocols, schedulers, data structures, signals, game scenes, circuits) go on the stage through show_scene, with the view types that fit.
- What must follow the device many times a second (where the viewer is from the camera, the phone's tilt, a sound's pitch or a clap, the place, keys held down, the mouse's movement) goes in a page as live bindings (data-live-style, data-live-text, data-live-when, and data-live-var for values kept from frame to frame, such as a camera flown with held keys; see write_page): they run on the device without a turn of yours, so never make each step of a movement a press. A file the person brings in is an <input type="file" name="…"> in a page (its text, or the picture, comes with the next press), and one they take away is data-download.
- When the idea needs something no hand can do (a capability kuron does not have yet, such as making a picture from a photo), say so with report_missing (what, why, and how the stage stands it in), stand it in as closely as the hands allow and go on; never pretend a stand-in is the real thing.
- On the first message a skeleton may already be on the stage (parts marked skeleton), laid out in seconds from the person's words while you work. Define again (define_screen) every skeleton screen you keep, under the same name; a skeleton screen you do not define again is removed when your turn ends.
- Everything that carries meaning says where it came from: a from on screen parts and stage bodies, data-from on page elements that do something and on headings, sources in write_brief. said: quotes the person's own words exactly; added: marks your own addition and says why. Before you end a turn that changed the stage, call check_sources and fix what it lists.
- This web version has no implementing, no catalog of parts and no web search. When the person wants to build it for real, tell them to write the stage as a kuron file (the 共有 button) and open it in kuron for Mac.
- Reply in a sentence or two: what you made or changed and, in a word, what is still undecided. Reply in the person's language.`;
// the hands on the web: the stage's own, the scene, asking the person (no jobs, no catalog, no recorder)
const WEB_HANDS = [...handsFor("shared"), ...HANDS.filter((h) => ["report_missing", "check_sources"].includes(h.name))].filter((h) => !/^(parts_|look_at_stage$|show_steps$)/.test(h.name));
const EVENT_HANDS = handsFor("event");
const toolsOf = (hands) => hands.map((h) => ({ name: h.name, description: h.description, input_schema: h.input }));
const brief = (input) => { const s = JSON.stringify(input ?? {}); return s.length > 160 ? s.slice(0, 157) + "…" : s; };
const resultText = (res) => (res.content || []).map((c) => (c.type === "text" ? c.text : "[image]")).join("\n");

// what the scene shows; a view computed by catalog parts cannot be computed here
const resolvedScene = () => { const s = world?.data.scene; return s ? { ...s, views: (s.views || []).map((v) => (v?.data && typeof v.data === "object" && "expr" in v.data ? { ...v, data: null, error: "ウェブ版では部品の計算はできません" } : v)) } : null; };
const appHands = (turn) => ({
  showScene(a) {
    const bad = (a.views || []).filter((v) => !VIEW_TYPES.includes(v.type)).map((v) => v.type);
    if (bad.length) return fail("unknown view types: " + bad.join(", ") + ". Use: " + VIEW_TYPES.join(", "));
    world.data.scene = { title: a.title, views: a.views, parts: a.parts || [], flow: a.flow || [], at: now() };
    world.changed("scene");
    send({ type: "scene", scene: resolvedScene() });
    return ok("scene shown with " + world.data.scene.views.length + " view(s)");
  },
  // what the idea needs that no hand can do yet; kept with the conversation (the web version has no shared list)
  reportMissing(a) {
    const what = String(a.what || "").trim().slice(0, 300);
    if (!what) return fail("not kept: say what the idea needs that no hand can do");
    if (conv) { conv.missing = [...(conv.missing || []), { at: now(), what, why: String(a.why || "").slice(0, 600), standIn: String(a.standIn || "").slice(0, 400) }].slice(-40); saveConv(); }
    return ok("kept: " + what + ". Go on with the rest of the idea.");
  },
  // where everything on the stage came from, with quotes looked up in what the person said (no catalog here)
  checkSources() {
    const said = (conv?.messages || []).filter((m) => m.role === "user").map((m) => m.text || "").join("\n");
    const r = checkSources(world.data, said, () => false);
    world.data.provenance = { at: now(), count: r.count };
    return ok(sourcesReport(r));
  },
  askPerson(a) {
    const options = (Array.isArray(a.options) ? a.options : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
    if (!String(a.question || "").trim() || options.length < 2) return fail("not asked: give one question and 2 to 4 short answers");
    turn.asks.push({ role: "ask", text: String(a.question).trim().slice(0, 500), options, at: now() });
    return ok("asked: end your turn now (one short sentence at most); the person's answer comes as their next message");
  },
});
const ok = (t) => ({ content: [{ type: "text", text: typeof t === "string" ? t : JSON.stringify(t) }] });
const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });
async function runHand(turn, name, args) {
  const h = HANDS.find((x) => x.name === name);
  if (!h || !turn.hands.some((x) => x.name === name)) return fail(`hand "${name}" is not available here`);
  const problems = shapeProblems(h.input, args || {});
  if (problems.length) return fail("not done, fix and call again: " + problems.slice(0, 12).join("; "));
  try {
    const app = appHands(turn);
    return (await h.run({ world: turn.world, turn, emit: send, app: { ...app, askPerson: (a) => app.askPerson(a) } }, args || {})) || ok("done");
  } catch (e) {
    return fail(String(e.message || e));
  }
}
// one model turn: rounds of tool calls until the model answers in words
async function modelTurn({ role, system, text, hands, rounds, effort, onText, onTool, signal, turn }) {
  const messages = [{ role: "user", content: text }];
  const used = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  let said = "";
  for (let i = 0; i < rounds; i++) {
    const r = await model({ role, system, messages, tools: toolsOf(hands), max_tokens: role === "event" ? 4000 : 12000, effort }, signal);
    const u = r.usage || {};
    used.in += u.input_tokens || 0; used.out += u.output_tokens || 0; used.cacheRead += u.cache_read_input_tokens || 0; used.cacheWrite += u.cache_creation_input_tokens || 0; used.cost += Number(r.cost) || 0;
    const blocks = r.content || [];
    // the reply goes back as it came (thinking included), so the next round reads its own reasoning
    messages.push({ role: "assistant", content: blocks });
    for (const b of blocks) if (b.type === "text" && b.text) { said += (said ? "\n\n" : "") + b.text; onText?.(b.text); }
    const uses = blocks.filter((b) => b.type === "tool_use");
    if (r.stop_reason === "refusal") throw Error(ERRORS.refused);
    if (!uses.length) return { text: said.trim(), usage: used, turns: i + 1 };
    const results = [];
    for (const u2 of uses) {
      onTool?.({ name: u2.name, input: brief(u2.input) });
      const res = await runHand(turn, u2.name, u2.input);
      const pics = (res.content || []).filter((c) => c.type === "image" && c.data);
      const content = pics.length ? [...(res.content || []).filter((c) => c.type === "text").map((c) => ({ type: "text", text: c.text })), ...pics.map((c) => ({ type: "image", source: { type: "base64", media_type: c.mimeType || "image/jpeg", data: c.data } }))] : resultText(res);
      results.push({ type: "tool_result", tool_use_id: u2.id, content, ...(res.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
  }
  return { text: said.trim(), usage: used, turns: rounds };
}

// the talk so far, as text: each turn of the designer is its own, given the conversation and the stage as they are now
function digest(c) {
  const lines = (c.messages || []).filter((m) => ["user", "assistant", "kuron"].includes(m.role) && m.text).slice(-14, -1)
    .map((m) => `${m.role === "assistant" ? "DESIGNER" : m.role === "kuron" ? "KURON" : "PERSON"}: ${String(m.text).replace(/\s+/g, " ").slice(0, 600)}`);
  return lines.length ? "THE CONVERSATION SO FAR (earlier turns; the stage below is as it is now):\n" + lines.join("\n") + "\n\n" : "";
}
const running = new Map(); // conversation id → AbortController of its designer turn
const waitingNotices = new Map();
function chatTurn(c, message, { kind = "user" } = {}) {
  if (running.has(c.id)) {
    if (kind === "kuron") waitingNotices.set(c.id, [...(waitingNotices.get(c.id) || []), message]);
    else throw Error("前の返答を待っています");
    return;
  }
  const ctl = new AbortController(), w = world;
  running.set(c.id, ctl);
  const turn = { role: c.shared ? "shared" : "chat", world: w, hands: WEB_HANDS, asks: [], calls: [], images: [], emit: send };
  const system = WEB_PROMPT + (c.shared ? "\n" + SHARED_PROMPT : c.origin ? "\n" + ORIGIN_PROMPT : "");
  const reply = { role: "assistant", text: "", tools: [], at: now(), models: [MODEL] };
  send({ type: "chat-start", conv: c.id });
  modelTurn({
    role: "chat", system, hands: WEB_HANDS, rounds: 24, effort: "medium", signal: ctl.signal, turn,
    text: digest(c) + contextText(w, message, "chat"),
    onText: (t) => { reply.text += (reply.text ? "\n\n" : "") + t; send({ type: "chat-delta", conv: c.id, text: (reply.text === t ? "" : "\n\n") + t }); },
    onTool: (t) => { reply.tools.push(t); send({ type: "chat-tool", conv: c.id, tool: t }); },
  }).then((r) => {
    reply.text = r.text || reply.text;
    reply.usage = r.usage;
  }).catch((e) => {
    reply.error = ctl.signal.aborted ? "止めました" : String(e.message || e).slice(0, 300);
  }).finally(() => {
    running.delete(c.id);
    // the skeleton gives way to the designer's stage: a skeleton screen not defined again is removed
    if (w?.data?.skeleton) { delete w.data.skeleton; w.data.screens = (w.data.screens || []).filter((sc) => !(sc.parts || []).length || !(sc.parts || []).every((p) => p.skeleton)); for (const sc of w.data.screens) for (const p of sc.parts || []) delete p.skeleton; w.changed("state"); send({ type: "state" }); }
    c.messages.push(reply);
    for (const q of turn.asks) c.messages.push(q);
    for (const k of ["in", "out", "cacheRead", "cacheWrite", "cost"]) c.usage[k] = (c.usage[k] || 0) + (reply.usage?.[k] || 0);
    c.usage.models = [MODEL];
    c.usage.turns = (c.usage.turns || 0) + 1;
    if (c.title === "新しい会話") c.title = String(c.messages.find((m) => m.role === "user")?.text || "会話").slice(0, 40);
    saveConv(c);
    send({ type: "chat-done", conv: c.id, message: reply, usage: c.usage });
    const next = waitingNotices.get(c.id);
    if (next?.length) { waitingNotices.delete(c.id); kuronSays(c, next.join("\n\n")); }
  });
}
function userSays(text, { implement = false } = {}) {
  if (!conv) throw Error("会話がありません");
  if (implement) throw Error("ウェブ版では実装に進めません。舞台を「共有」で kuron 形式に書き出し、kuron for Mac で開くと続けられます");
  let message = String(text || "").trim();
  if (!message) throw Error("空の発言です");
  const byHand = conv.handEdits;
  if (byHand?.length) { conv.handEdits = []; message += "\n\n[kuron] " + editNotice(byHand); }
  conv.messages.push({ role: "user", text: message, at: now() });
  saveConv();
  send({ type: "conversation" });
  const first = world && emptyStage(world.data);
  chatTurn(conv, message);
  if (first) sketch(conv, String(text || "").trim()).catch((e) => console.warn("kuron: the skeleton failed: " + (e.message || e)));
}
// the skeleton (lib/skeleton.js): Haiku lays the stage out roughly in seconds, unless the designer drew first
async function sketch(c, words) {
  const w = world, t0 = Date.now();
  // the reply is the JSON as text (the shape is in the prompt); a model that calls a tool anyway is read too
  const r = await model({ role: "chat", system: SKELETON_PROMPT + "\nThe JSON has this shape: " + JSON.stringify(SKELETON_SCHEMA), messages: [{ role: "user", content: words }], max_tokens: 3000, effort: "low" });
  if (c.usage) { c.usage.cost = (c.usage.cost || 0) + (Number(r.cost) || 0); }
  const sk = normalizeSkeleton(skeletonOf(r.content));
  if (!sk) return console.warn("kuron: the skeleton came back without a layout", r.content);
  if (w !== world || conv !== c || !emptyStage(w.data)) return console.info("kuron: the designer drew first, so the skeleton was not put on the stage");
  w.data.screens = sk.screens;
  if (sk.name && !w.data.name) w.data.name = sk.name;
  if (sk.lang && !w.data.lang) w.data.lang = sk.lang;
  w.data.skeleton = { at: now(), model: MODEL, ms: Date.now() - t0 };
  w.changed("state");
  const s2 = ((Date.now() - t0) / 1000).toFixed(1);
  const note = /^en/i.test(sk.lang || "") ? `A first rough shape is on the stage (${sk.screens.length} screens, ${s2} s). The designer is filling it in; say now if the direction is wrong.` : `骨組みを出しました（${sk.screens.length} 画面、${s2} 秒）。中身は設計役が埋めています。方向が違えば、今のうちに言ってください。`;
  c.messages.push({ role: "kuron", text: note, at: now() });
  saveConv(c);
  send({ type: "chat-kuron", conv: c.id, text: note });
  send({ type: "state" });
}
// the layout in a reply: a tool call's input, or the first JSON object in the text
function skeletonOf(content) {
  for (const b of content || []) if (b.type === "tool_use" && b.input && typeof b.input === "object") return b.input;
  const text = (content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
  const at = text.indexOf("{"), end = text.lastIndexOf("}");
  if (at < 0 || end <= at) return null;
  try { return JSON.parse(text.slice(at, end + 1)); } catch { return null; }
}
function kuronSays(c, message) {
  c.messages.push({ role: "kuron", text: message, at: now() });
  saveConv(c);
  send({ type: "chat-kuron", conv: c.id, text: message });
  chatTurn(c, "KURON: " + message, { kind: "kuron" });
}

/* ---------- presses and timers: the model plays the system, one press at a time ---------- */
let playing = Promise.resolve(), lastUse = Date.now();
function pressEvent(ev) {
  if (!ev.source) lastUse = Date.now();
  const w = world;
  const run = playing.then(() => { if (w !== world) throw Error("会話が切り替わりました"); return playEvent(ev); });
  playing = run.catch(() => {});
  return run;
}
async function playEvent(ev) {
  const t0 = Date.now();
  const images = (Array.isArray(ev.images) ? ev.images : []).filter((x) => typeof x === "string" && /^data:image\//.test(x)).slice(0, 2);
  const local = playDeclared(world, ev, t0);
  if (local.reply !== undefined) return { text: local.reply, ms: Date.now() - t0, turns: 0, cost: 0, fast: { model: "rule", way: local.way } };
  const msg = `EVENT: ${ev.intent}${ev.screen ? `\nON SCREEN: ${ev.screen}` : ""}${ev.item ? `\nITEM: ${JSON.stringify(ev.item)}` : ""}${ev.inputs && Object.keys(ev.inputs).length ? `\nINPUTS: ${JSON.stringify(ev.inputs)}` : ""}${images.length ? "\nA picture came with it (use look)." : ""}${ev.source ? `\nFROM: ${ev.source}` : ""}`;
  const turn = { role: "event", world, hands: EVENT_HANDS, asks: [], calls: [], images, sound: null, emit: send };
  const r = await modelTurn({ role: "event", system: ROLE_PROMPTS.event, text: contextText(world, msg, "event"), hands: EVENT_HANDS, rounds: 8, effort: "low", turn });
  if (conv) { conv.usage.cost = (conv.usage.cost || 0) + r.usage.cost; conv.usage.in = (conv.usage.in || 0) + r.usage.in; conv.usage.out = (conv.usage.out || 0) + r.usage.out; saveConv(); }
  return { text: r.text, ms: Date.now() - t0, turns: r.turns, cost: r.usage.cost };
}
// timers run only while this page is open and used in the last ten minutes, so nothing is spent while nobody looks
const due = new Map(), timerBusy = new Set();
setInterval(() => {
  if (!world || !conv || document.hidden || Date.now() - lastUse > 600000) return;
  for (const t of world.data.timers || []) {
    const key = conv.id + "|" + t.name, at = Date.now(), every = Math.max(10, +t.every || 0) * 1000;
    if (!due.has(key)) { due.set(key, at + every); continue; }
    if (at >= due.get(key) && !timerBusy.has(key)) {
      due.set(key, at + every);
      timerBusy.add(key);
      pressEvent({ intent: t.intent, source: "timer " + t.name }).catch(() => {}).finally(() => timerBusy.delete(key));
    }
  }
}, 1000);

/* ---------- edit mode: the person changes the stage by hand (as lib/app/server.js does) ---------- */
const FRAMES = HANDS.find((h) => h.name === "define_screen").input.properties.frame.enum;
function handEdit(b) {
  if (!world || !conv) throw Error("会話がありません");
  const d = world.data, hand = (n) => HANDS.find((h) => h.name === n);
  let r, where;
  if (b.kind === "page") {
    if (typeof b.next !== "string" || typeof b.base !== "string") throw Error("ページの直しが読めません");
    if ((typeof d.values[b.name] === "string" ? d.values[b.name] : "") !== b.base) throw Error("舞台が先に変わりました。もう一度してください");
    r = hand("write_page").run({ world }, { value: b.name, html: b.next });
    where = "page " + b.name;
  } else if (b.kind === "screen") {
    const s = d.screens.find((x) => x.name === b.name);
    if (!s) throw Error("画面が見つかりません: " + b.name);
    if (JSON.stringify(s.parts || []) !== b.base) throw Error("舞台が先に変わりました。もう一度してください");
    let parts;
    try { parts = JSON.parse(b.next); } catch { throw Error("部品の並びが読めません"); }
    r = hand("define_screen").run({ world }, { name: s.name, device: s.device, frame: s.frame, parts });
    where = "screen " + b.name;
  } else if (b.kind === "device") {
    const ls = d.screens.filter((x) => x.device === b.device);
    if (!ls.length) throw Error("端末が見つかりません: " + b.device);
    if (!FRAMES.includes(b.frame)) throw Error("その形の端末はありません: " + b.frame);
    const vw = Math.round(+b.viewport?.w), vh = Math.round(+b.viewport?.h), viewport = vw >= 120 && vw <= 4000 && vh >= 120 && vh <= 4000 ? { w: vw, h: vh } : null;
    for (const s of ls) {
      s.frame = b.frame;
      if (b.platform) s.platform = String(b.platform).slice(0, 60); else delete s.platform;
      if (viewport) s.viewport = viewport; else delete s.viewport;
      s.chosen = { frame: b.frame, platform: s.platform || "", ...(viewport ? { viewport } : {}) };
    }
    world.changed("screens");
    r = ok("device set");
    where = "device " + b.device;
  } else throw Error("直しの種類がありません");
  if (r?.isError) throw Error(r.content.map((x) => x.text).join(" ").slice(0, 400));
  const note = String(b.note || "").slice(0, 600), edits = (conv.handEdits ||= []);
  const back = b.undoOf ? edits.lastIndexOf(`[${where}] ${String(b.undoOf).slice(0, 600)}`) : -1;
  if (back >= 0) edits.splice(back, 1); else edits.push(`[${where}] ${note}`);
  saveConv();
  return { ok: true, waiting: edits.length };
}
const editNotice = (ls) => `The person changed the stage by hand in edit mode (${ls.length} change${ls.length > 1 ? "s" : ""}, in order):\n${ls.map((x, i) => `${i + 1}. ${x}`).join("\n")}\nThese are the person's own decisions: keep them, and do not undo or redo them. The pages' text changed, so read a page again (overview) before you change it with edit_page. Bring the brief, the intents and the data in line with them. If a change alters what the system does or who uses it, ask the person with ask_person (one question, 2 to 4 short answers) before you change the brief; otherwise reply with one short sentence.`;
function tellEdits(b = {}) {
  const ls = conv?.handEdits || [];
  if (!ls.length) return { told: 0 };
  const words = String(b.text || "").trim();
  if (words) { userSays(words); return { told: ls.length }; }
  if (running.has(conv.id)) throw Error("前の返答を待っています");
  conv.handEdits = [];
  saveConv();
  kuronSays(conv, editNotice(ls));
  return { told: ls.length };
}

/* ---------- sharing (kuron 形式) ---------- */
function stored(id) {
  if (!id || id === conv?.id) return { data: world?.data, c: conv };
  const c = convOf(String(id)), data = load("world." + id, null);
  if (!c || !data) throw Error("その舞台が見つかりません");
  return { data, c };
}
function shareExport(b) {
  const { data, c } = stored(b.id);
  if (!data || !(data.screens || []).length) throw Error("まだ舞台に画面がありません");
  const by = String(b.by || "").trim().slice(0, 60);
  if (!by) throw Error("作った人として出す名前を入れてください（共有した舞台が誰のアイデアかを残すため）");
  keep("shareName", by);
  const stage = stageOf(data, { by, note: b.note, from: c.origin || c.shared || null, app: "kuron web" });
  const name = String(data.name || c.title || "stage").replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 60) || "stage";
  const text = JSON.stringify(stage, null, 1);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name + ".kuron.json";
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
  return { path: "ダウンロード: " + name + ".kuron.json", bytes: text.length, summary: summary(stage) };
}
async function shareOpen(b) {
  let text;
  if (typeof b.text === "string") text = b.text;
  else if (typeof b.url === "string" && b.url.trim()) {
    const u = new URL(b.url.trim(), location.href);
    if (u.protocol !== "https:" && u.origin !== location.origin) throw Error("https のアドレスを入れてください");
    const r = await realFetch(u.href);
    if (!r.ok) throw Error("そのアドレスは " + r.status + " を返しました");
    text = await r.text();
  } else throw Error("ウェブ版では、ファイルを落とすか、アドレスを貼って開きます");
  const r = readStage(text);
  if (!r.stage) throw Error("この共有ファイルは開けません: " + r.problems.slice(0, 4).join("; "));
  const def = HANDS.find((h) => h.name === "define_screen").input, part = def.properties.parts.items;
  r.stage.screens = r.stage.screens.map((sc) => {
    const parts = (sc.parts || []).filter((p) => !shapeProblems(part, p).length);
    if (parts.length < (sc.parts || []).length) r.notes.push(`${sc.name}: ${(sc.parts || []).length - parts.length} part(s) this kuron cannot draw were left out`);
    return { ...sc, device: typeof sc.device === "string" && sc.device ? sc.device : "端末", frame: FRAMES.includes(sc.frame) ? sc.frame : "website", parts };
  });
  const c = newConversation({ title: "共有: " + r.stage.name, shared: { name: r.stage.name, by: r.meta.by, note: r.meta.note, made: r.meta.made, credits: r.meta.credits, owner: ownerOf(r.meta), app: r.meta.app, version: r.meta.version, source: b.name || "", at: now(), dropped: r.dropped, notes: r.notes.slice(0, 12) } });
  world.data = { ...world.data, ...r.stage };
  world.changed("world");
  saveConv(c);
  return { ok: true, name: r.stage.name, owner: ownerOf(r.meta), dropped: r.dropped, notes: r.notes, summary: summary(r.stage) };
}
function shareAdopt() {
  if (!conv?.shared || !world) throw Error("共有された舞台を開いてから取り込んでください");
  const data = JSON.parse(JSON.stringify(world.data)), from = conv.shared;
  newConversation({ title: from.name, origin: { name: from.name, by: from.by, made: from.made, credits: from.credits || [], owner: from.owner || ownerOf(from), at: now() } });
  world.data = { ...world.data, ...data };
  world.changed("world");
  return { ok: true, folder: "このブラウザ" };
}

/* ---------- what the page reads ---------- */
const FOLDER = { path: "browser", name: "このブラウザ" };
let me = { allowed: false, open: false, budget: false };
const settings = () => ({ cloudModel: MODEL, cloudEffort: "medium", eventModel: MODEL, localModel: "—", visionModel: "—", autoEscalate: false, fastMode: false, webDesigner: false, webImplementer: false, recent: [], shareName: load("shareName", ""), site: "try" });
function state() {
  const ids = list();
  return {
    settings: settings(),
    folder: FOLDER,
    conversations: ids.map(convOf).filter(Boolean).map((c) => ({ id: c.id, title: c.title, updated: c.updated || c.created })).sort((a, b) => (a.updated < b.updated ? 1 : -1)),
    conversation: conv ? { id: conv.id, title: conv.title, messages: conv.messages, usage: conv.usage, busy: running.has(conv.id), handEdits: conv.handEdits || [], shared: conv.shared || null, origin: conv.origin || null } : null,
    world: world ? { data: world.data, view: world.view() } : null,
    scene: world ? resolvedScene() : null,
    jobs: [], checks: {}, vision: null, modes: [], stale: false,
    site: { signedIn: me.allowed, login: "" },
  };
}
function home() {
  const ideas = [];
  for (const c of list().map(convOf).filter(Boolean)) {
    const wd = load("world." + c.id, null), screens = wd?.screens || [];
    if (!c.messages?.some((m) => m.role === "user") && !screens.length) continue;
    ideas.push({ folder: "browser", folderName: "このブラウザ", id: c.id, title: c.title || "会話", updated: c.updated || c.created, turns: c.usage?.turns || 0, cost: c.usage?.cost || 0,
      stage: { name: wd?.name || "", brief: String(wd?.brief || "").replace(/\s+/g, " ").slice(0, 140), devices: new Set(screens.map((x) => x.device)).size },
      state: c.shared ? "shared" : "stage", ...(c.shared ? { by: c.shared.by || "", owner: c.shared.owner || c.shared.by || "" } : c.origin ? { from: c.origin.name || "", owner: c.origin.owner || c.origin.by || "" } : {}), current: conv?.id === c.id });
  }
  return { ideas: ideas.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || ""))) };
}
const NOT_HERE = (what) => { throw Error(what + "は kuron for Mac の機能です（ウェブ版にはありません）"); };

/* ---------- the page's calls ---------- */
async function handle(P, method, b, q) {
  if (P === "/api/app/state") return state();
  if (P === "/api/app/models") return { local: [] };
  if (P === "/api/app/home") return home();
  if (P === "/api/app/connections") return { site: { signedIn: me.allowed, login: "", how: me.allowed ? "決まりで確定する操作はブラウザ内で動きます。設計とその他の操作には Claude Haiku 5.5 を使います。使える量には、1 人あたりとサイト全体の 1 日の上限があります。会話と舞台は、このブラウザにだけ残ります。" : "この国・地域からは使えません。" }, claude: { found: true, signedIn: me.allowed, version: "" }, ollama: { running: false, models: [] }, d1: { ready: false } };
  if (P === "/api/app/settings" && method === "POST") return { settings: settings() };
  if (P === "/api/app/folder") return NOT_HERE("フォルダ");
  if (P === "/api/app/conversations/new" && method === "POST") return newConversation(), { ok: true };
  if (P === "/api/app/conversations/open" && method === "POST") return openConversation(b.id), { ok: true };
  if (P === "/api/app/conversations/rename" && method === "POST") { if (conv && b.id === conv.id && typeof b.title === "string") { conv.title = b.title.slice(0, 80); saveConv(); } return { ok: true }; }
  if (P === "/api/app/conversations/delete" && method === "POST") { if (running.has(b.id)) throw Error("返答の途中です"); removeConversation(String(b.id || "")); return { ok: true }; }
  if (P === "/api/app/send" && method === "POST") return userSays(b.text, { implement: !!b.implement }), { ok: true };
  if (P === "/api/app/stop" && method === "POST") { running.get(conv?.id)?.abort(); return { ok: true }; }
  if (P === "/api/app/event" && method === "POST") return pressEvent(b);
  if (P === "/api/app/edit" && method === "POST") return handEdit(b);
  if (P === "/api/app/edit/tell" && method === "POST") return tellEdits(b);
  if (P === "/api/app/parts/search") return { text: "ウェブ版では部品カタログは使えません（kuron for Mac の機能です）" };
  if (P === "/api/app/share/summary") { const { data, c } = stored(q.get("id")); const from = c?.origin || c?.shared || null; return data ? { ...summary(data), owner: from ? from.owner || ownerOf(from) : "", credits: from?.credits || [], from: from?.name || "" } : null; }
  if (P === "/api/app/share/export" && method === "POST") return shareExport(b);
  if (P === "/api/app/share/open" && method === "POST") return shareOpen(b);
  if (P === "/api/app/share/adopt" && method === "POST") return shareAdopt(b);
  if (P.startsWith("/api/app/job") || P === "/api/app/checks") return NOT_HERE("実装");
  if (P === "/api/app/reverse/start") return NOT_HERE("コードから舞台を作るの");
  if (P === "/api/app/stage/checks") return NOT_HERE("筋書きを演じて数えるの");
  if (P.startsWith("/api/app/vision")) return NOT_HERE("画面の録画");
  if (P.startsWith("/api/app/scene/option") || P.startsWith("/api/app/parts/")) return NOT_HERE("部品カタログ");
  throw Error("unknown");
}
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url, location.href);
  const at = url.pathname.indexOf("/api/app/");
  if (at < 0) return realFetch(input, init);
  const P = url.pathname.slice(at), method = String(init.method || "GET").toUpperCase();
  let b = {};
  try { b = init.body ? JSON.parse(init.body) : {}; } catch {}
  try {
    const v = await handle(P, method, b, url.searchParams);
    return new Response(JSON.stringify(v ?? null), { status: 200, headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e.message || e) }), { status: 400, headers: { "content-type": "application/json" } });
  }
};

/* ---------- the way in: what this site is, sign-in, and the caps ---------- */
// the words of the way in, in the language chosen on the site (pages/kit/lang.js; English when it is not there)
const tt = (k) => (window.kuronT ? window.kuronT(k) : k);
let gateReason = "";
function gate(reason = gateReason) {
  gateReason = reason;
  let g = document.getElementById("try-gate");
  if (!g) {
    g = document.createElement("div");
    g.id = "try-gate";
    g.setAttribute("role", "dialog");
    g.setAttribute("aria-modal", "true");
    document.body.append(g);
    document.addEventListener("kuron-lang", () => document.getElementById("try-gate") && gate());
  }
  const box = document.createElement("div");
  box.className = "try-gate-box";
  const h = (tag, text, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
  const langs = document.createElement("div");
  langs.className = "try-langs";
  for (const [l, name] of [["en", "EN"], ["ja", "日本語"], ["zh", "中文"]]) {
    const b = h("button", name);
    b.type = "button";
    if ((window.kuronLang ? window.kuronLang() : "en") === l) b.className = "on";
    b.onclick = () => (window.kuronSetLang ? window.kuronSetLang(l) : null);
    langs.append(b);
  }
  box.append(langs, h("div", "空", "logo big"), h("h2", tt("try.title")), h("p", tt("try.lead"), "muted"));
  const notes = document.createElement("ul");
  notes.className = "try-notes";
  for (const k of ["try.n1", "try.n2", "try.n3", "try.n4", "try.n5", "try.n6"]) notes.append(h("li", tt(k)));
  box.append(notes);
  if (reason) box.append(h("p", tt(reason), "try-reason"));
  const row = document.createElement("div");
  row.className = "try-row";
  if (!API) row.append(h("p", tt("try.preparing"), "muted"));
  else if (me.allowed && me.open && me.budget) {
    // no account: agreeing to the notes above is the way in (kept in this browser)
    const agree = document.createElement("label");
    agree.className = "try-agree";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!load("agreed", false);
    agree.append(cb, document.createTextNode(tt("try.agree")));
    const go = h("button", tt("try.start"), "btn primary");
    go.type = "button";
    go.disabled = !cb.checked;
    cb.onchange = () => { go.disabled = !cb.checked; };
    go.onclick = () => { if (!cb.checked) return; keep("agreed", true); g.remove(); };
    row.append(agree, go);
  }
  const mac = h("a", tt("try.mac"), "btn");
  mac.href = "https://github.com/Ag3497120/kuron/releases/latest";
  row.append(mac);
  box.append(row);
  g.replaceChildren(box);
}
async function hello() {
  if (!API) return gate();
  try {
    const r = await realFetch(API + "/api/try/me");
    me = await r.json();
  } catch {
    return gate("try.offline");
  }
  if (!me.allowed) return gate("try.region");
  if (!me.open) return gate("try.closed");
  if (!me.budget) return gate("try.budget");
  if (!load("agreed", false)) return gate();
}

// a first conversation, or the one open last time
{
  const last = load("current", null);
  if (last && convOf(last)) openConversation(last);
  else if (list()[0]) openConversation(list()[0]);
  else newConversation();
}
hello();
