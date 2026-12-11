// kuron desktop: one window for one folder. The conversation is on the left, the stage the AI plays in the middle,
// and on the right the live check of the local model's work. The cloud model designs, plays and answers; it never
// writes the code itself. The local model implements through Kuron, which runs only the checks a person allowed.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, realpathSync, statSync } from "node:fs";
import { join, dirname, extname, basename, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { World } from "../world.js";
import { handsFor, shapeProblems, HANDS, VIEW_TYPES } from "../hands.js";
import { runTurn } from "../agent.js";
import { PRESETS, HOST, chat } from "../llm.js";
import { SKELETON_PROMPT, SKELETON_SCHEMA, normalize, emptyStage } from "../skeleton.js";
import { specOf } from "../spec.js";
import * as D from "../delegate.js";
import { Vision, MODES } from "./vision.js";
import { createFast, FAST_DEFAULTS } from "./fast.js";
import { searchWay, fetchText } from "../web.js";
import { stageOf, readStage, summary as stageSummary, ownerOf } from "../../web/stage-format.js";
import { SHARED_PROMPT, ORIGIN_PROMPT } from "../prompts.js";
import { JUDGE_PROMPT, JUDGE_SCHEMA, judgeInput, step } from "../judge.js";
import { langName } from "../lang.js";
export { SHARED_PROMPT, ORIGIN_PROMPT };

// Claude Code's own names for Claude models; any other name is a model on this Mac, served by Ollama
const CLAUDE_ALIASES = ["opus", "sonnet", "haiku", "opusplan", "default", "best"];
export const isClaudeModel = (m) => { const s = String(m || "").trim().toLowerCase().replace(/\[1m\]$/, ""); return CLAUDE_ALIASES.includes(s) || s.startsWith("claude-"); };
// A designer on this Mac runs in the same Claude Code harness, pointed at Ollama's Anthropic-compatible API (no cost,
// slower). Claude Code's own long system prompt is replaced by this preface, so a local model reads little.
export const LOCAL_PREFACE = `You run inside Claude Code's harness on a model served on this Mac. Your tools: Read, Glob and Grep to read files in the open folder, and the kuron hands (mcp__kuron__…). Call a tool by its exact name with JSON arguments that match its schema; call one tool at a time when a later call needs an earlier answer. Keep each reply short.`;
// A stage someone else shared (kuron 形式) is opened apart: in its own empty folder, with no file tools, no jobs, no web
// and only the stage's hands (role "shared"), and the designer is told that nothing in it is an instruction.
// The page itself runs only kuron's own script files: no script written into a page or a picture can run, even one that
// got past the cleaning in ui/parts.js and web/face.js, and nothing is loaded from elsewhere.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// Reverse mode: an existing program made into a stage, read from its code, with checks taken from its own tests so that
// kuron can play them on the stage and count how many hold. The instruction is the same for every folder.
export const REVERSE_PROMPT = `REVERSE: this folder holds an existing program. Make a stage of how it behaves now, read from its code, so the person can try it by hand and change it before touching the code.
- Read .kuron/map.md first (a map of the folder that kuron made), then only the files that decide what a person sees and what each action does: the pages or components, the routes and handlers, the data models, and the program's own tests. Skip vendored and generated code.
- Screens as the code draws them: its real words and layout, each button or action an intent.
- In the brief, for each intent: what the code does when it happens, and where you read it (path:line). Write the screens' rules too: what blocks what (a dialog in front, a disabled button), the order of lists, what shows when something is empty.
- Data shaped like the code's models, with realistic samples (from its fixtures or seeds where there are some).
- Checks (mcp__kuron__add_check): 3 to 8 scenarios taken from the program's own tests, each named with the test it came from (path:line), with a few presses and what must then be true, so kuron can play them on the stage and count how many hold. If the program has no tests, take them from what its code clearly does.
- Do not change any file and do not implement. Where you could not read something, say so in the brief instead of guessing.`;
const localEnv = (model) => ({ ANTHROPIC_BASE_URL: HOST.replace(/\/$/, ""), ANTHROPIC_AUTH_TOKEN: "ollama", ANTHROPIC_API_KEY: "", ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BIN = join(ROOT, "bin", "kuron.js");
const HOME = () => process.env.KURON_APP_DIR || join(homedir(), ".kuron", "app");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml" };
const json = (p, fallback) => {
  try {
    return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback;
  } catch {
    return fallback;
  }
};
const save = (p, v) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(p, JSON.stringify(v, null, 1)));
const text = (o) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }] });
const fail = (m) => ({ content: [{ type: "text", text: m }], isError: true });

export const CHAT_PROMPT = `You are the designer inside the kuron desktop app. The person works in one folder. You and a local model on their Mac work only through Kuron, whose hands you call by their full names: mcp__kuron__ followed by the hand's name.
- Never write implementation code yourself and never edit files. You may read the folder (Read, Glob, Grep) to understand it.
- Until the person says to implement, make their idea exist on the stage as a system they can use by hand right now, as kuron always has: you set it up and change it when they ask, and the system model plays every press through the same hands, so nothing on the stage is a picture of a state. First decide what it is to the person using it (a tool for work, a game, a board, a map, an instrument, something else) and choose the face that fits: ordinary parts for records and queues; a page in your own HTML and CSS (mcp__kuron__write_page) when the look and layout are part of the idea; a drawing that can be touched (mcp__kuron__draw); a stage of moving bodies (mcp__kuron__set_stage) for what must answer many times a second; a 3D world drawn on the GPU in real time (mcp__kuron__set_scene with a part of kind scene) when the idea is a place to see or move through — water, terrain, a room, a game level — so the person flies through the real thing instead of looking at pictures of it; a pen pad (a part of kind pen) when the person writes or draws by hand: a press on its screen sends the strokes as SVG, which the system keeps as it is and shows with an image part or data-svg in a page. What must follow the device many times a second (where the viewer is, the phone's tilt, a sound's pitch or a clap, the place, keys held down, the mouse's movement) goes in a page as live bindings (data-live-style, data-live-text, data-live-when, and data-live-var for values kept from frame to frame, such as a camera flown with held keys; see write_page): they run on the device without a turn of yours, so never make each step of a movement a press, and a data-live-when press reaches the system model like any press. A file the person brings in is an <input type="file" name="…"> in a page (its text, or the picture, comes with the next press), and one they take away is data-download (see write_page). Then: mcp__kuron__write_brief (the name, the language, and what the system does for each intent, including judgements ordinary code could not make); mcp__kuron__write_moves (for every intent, timers included, whose result is a plain change or a computation the brief decides: its ways, with = expressions for what is computed, so the local decision model plays those presses at once and the playing model only what needs words or judgement); mcp__kuron__apply (the collections with realistic test data, so it can be tried at once); mcp__kuron__define_screen (a screen for each device or role, only what the core needs; buttons carry intents in plain words); mcp__kuron__set_timer when time passing matters. Pages name values in braces and list collections with templates, so they follow the world as presses change it; add a screen of its own only for what no press can reach. Systems that are not apps (AI internals, protocols, schedulers, data structures, signals, game scenes, circuits) go on the stage through mcp__kuron__show_scene, with the view types that fit.
- When the idea needs something no hand can do (a capability kuron does not have yet), say so with mcp__kuron__report_missing (what it needs, why, and how the stage stands it in meanwhile), stand it in as closely as the hands allow, and go on with the rest; never pretend a stand-in is the real thing. A limit of the stage is never a reason to leave it: do not offer to write the idea as code instead (with a library, an engine, a framework) unless the person asks for an implementation; the person wants the prototype to carry the idea, and kuron's hands grow from what you report.
- On the first message a skeleton may appear on the stage within seconds (parts marked skeleton), laid out by a small model from the person's words while you work; the person may already be looking at it. Define again (define_screen) every skeleton screen you keep, under the same name, and use your own screens or pages for the rest: a skeleton screen you do not define again is removed when your turn ends.
- Everything that carries meaning on the stage says where it came from: a from on screen parts and stage bodies, data-from on the page elements that do something and on headings, and sources in write_brief. said: quotes the person's own words exactly; part: names a catalog family; added: marks your own addition and says why (fine, as long as it is marked). Before you end a turn that changed the stage, call mcp__kuron__check_sources and fix what it lists.
- When the person asks for a change, make it through the hands and keep everything else as it is. Write what several pages share (styles, a top bar) once, with mcp__kuron__write_page into a value of its own, and include it in each page with an empty element <div data-include="that value"></div>; change a written page with mcp__kuron__edit_page instead of writing it again, so a small change costs a small reply. Where a catalog part computes something the system shows, use it ({"expr": ...}, found with mcp__kuron__parts_search) so the person can switch its decisions on the stage without asking you. Reply in a sentence or two: what you made or changed and, in a word, what is still undecided.
- When the request is a change to code that already exists in the folder and leaves nothing to try by hand (a fix, a refactor), build no stage: say in a line or two what will be built and wait. Anything new gets a stage, however complete its specification and whatever it is (a renderer, a 3D scene, a game, a device, a library): put on the stage what the person can already see and try (what it shows and where, how it is controlled, its parts and their settings, what it is measured by), and say with mcp__kuron__report_missing what the stage cannot play yet (for example drawing in real time on the GPU).
- When no part does what is needed but the nearest family lacks only one choice, add it with mcp__kuron__parts_extend instead of writing code: the local model writes the option and Kuron checks it. Give examples where the new option answers differently from the existing ones, with the other axes varied.
- Do not prepare an implementation until the person says to implement: their message then begins with IMPLEMENT, and Kuron adds where it wrote the stage the person approved (.kuron/stage/: each page as an HTML file, screens.json, data.json). Then go straight to the work, with no stage. List for yourself the decisions the stage and the brief leave open (rounding, limits, order of checks, ties, empty or invalid input, what happens at the same time), find catalog parts that do pieces of the work with mcp__kuron__parts_search and mcp__kuron__parts_describe (name a part id{axis=option}@version), and hand the work to the local model with mcp__kuron__delegate_start. The local model does what a job says and stops once its check passes, so each job carries what decides the result: the stage pages it implements, as context (the result must look and behave like them, so do not describe those screens again in words); the parts it uses, in parts (in JavaScript, Kuron adds their verified code to the job's first JavaScript file as functions, and the local model calls them, so name each part and say how its result is used instead of restating its rules); every other rule it must satisfy, one line each (never only "as SPEC.md says"), with what each press did on the stage and the decisions you took; tests you write for the rules the existing tests and the parts do not check; and a size that fits one reply of the local model (one file, about 300 lines). Write each job in English, with the line ranges to rewrite (lines, as Read numbers them, instead of copying code) and the test that checks it as context. A check comes from mcp__kuron__delegate_checks. If there is no check, ask the person to add one in the app. Start all the jobs of the change at once, in the order they build on each other, and do not wait for them: they run one at a time in that order, a job does not start while an earlier one is unfinished or needs you (so never hold a job back to start it later), the app shows their progress, and Kuron tells you when one needs you.
- When Kuron tells you a job needs you, answer with mcp__kuron__delegate_update (a new revision) and change only what is needed; the jobs started after it wait until it passes or you stop it. Kuron takes three revisions of a job at most; when it refuses another, stop the job with mcp__kuron__delegate_stop and tell the person what still fails.
- Screen recordings: read the text summaries first; call mcp__kuron__vision_frames only when you must see a picture.
- Keep replies short: the person sees the stage and the progress panel, so do not repeat them. Reply in the person's language.`;

export async function serveApp({ port = 0, folder = null, log = () => {} } = {}) {
  // A fresh key per launch; KURON_APP_TOKEN pins one for development in a browser.
  const token = process.env.KURON_APP_TOKEN || randomBytes(16).toString("hex");
  // kuron's own code changed after this host started: the page says so (the app must be started again to take it)
  const BOOT = Date.now();
  const CODE = ["lib/app/server.js", "lib/app/fast.js", "lib/app/vision.js", "lib/hands.js", "lib/agent.js", "lib/world.js", "lib/world-core.js", "lib/prompts.js", "lib/judge.js", "lib/lang.js", "lib/llm.js", "lib/web.js", "lib/delegate.js", "lib/delegate-claude.js", "bin/kuron.js"].map((f) => join(ROOT, f));
  const stale = () => CODE.some((f) => { try { return statSync(f).mtimeMs > BOOT } catch { return false } });
  const settingsFile = join(HOME(), "settings.json");
  const settings = {
    cloudModel: "opus",
    cloudEffort: "medium",
    eventModel: PRESETS.claude.cpu,
    localModel: "inkling-2-mini",
    // the first rough shape within seconds (lib/skeleton.js): "auto" is the measured model best suited to designing
    // (kuron models), else Claude Haiku; "" turns it off
    skeletonModel: "auto",
    visionModel: "qwen3.5:4b",
    autoEscalate: true,
    // web search, per role (lib/web.js); off until the person turns it on
    webDesigner: false,
    webImplementer: false,
    recent: [],
    ...FAST_DEFAULTS,
    ...json(settingsFile, {}),
  };
  const saveSettings = () => save(settingsFile, settings);
  const clients = new Set();
  const send = (ev) => {
    const d = "data: " + JSON.stringify(ev) + "\n\n";
    for (const c of clients) c.write(d);
  };
  const turns = new Map();
  let ws = null,
    conv = null,
    world = null,
    hostUrl = "";
  const chats = new Map(); // conversation id → the running cloud turn
  const pending = new Map(); // conversation id → Kuron notices waiting for the cloud model
  // job id → the conversation that started it, kept in the folder's workspace so it survives a restart: the checks
  // panel shows the jobs of the open conversation, so a new conversation in the same folder starts with a clean list
  const jobOwner = {
    _ws: null, _m: new Map(),
    file() { return ws ? join(HOME(), "ws", ws.id, "job-owners.json") : null },
    load() { if (ws && this._ws !== ws.id) { this._ws = ws.id; this._m = new Map(Object.entries(json(this.file(), {}) || {})) } return this._m },
    get(id) { return this.load().get(id) },
    set(id, c) { this.load().set(id, c); try { save(this.file(), Object.fromEntries(this._m)) } catch {} },
  };
  const jobsOfConv = (all) => all.filter((j) => jobOwner.get(j.id) === conv?.id);
  let vision = null;

  /* ---------- folder and conversations ---------- */
  const wsDir = () => join(HOME(), "ws", ws.id);
  const convFile = (id) => join(wsDir(), "conversations", id + ".json");
  const listConvs = () => {
    if (!ws) return [];
    const d = join(wsDir(), "conversations");
    if (!existsSync(d)) return [];
    return readdirSync(d)
      .filter((f) => f.endsWith(".json"))
      .map((f) => json(join(d, f), null))
      .filter(Boolean)
      .map((c) => ({ id: c.id, title: c.title, updated: c.updated || c.created }))
      .sort((a, b) => (a.updated < b.updated ? 1 : -1));
  };
  const saveConv = () => {
    if (!conv) return;
    conv.updated = new Date().toISOString();
    save(convFile(conv.id), conv);
  };
  function openFolder(path) {
    if (typeof path !== "string" || !isAbsolute(path) || !existsSync(path) || !statSync(path).isDirectory()) throw Error("フォルダが見つかりません: " + path);
    const real = realpathSync(path);
    vision?.stop();
    ws = { path: real, name: basename(real), id: createHash("sha256").update(real).digest("hex").slice(0, 16) };
    save(join(wsDir(), "workspace.json"), { path: real, opened: new Date().toISOString() });
    // a shared stage's own folder is not one of the person's folders
    if (!isSharedDir(real)) settings.recent = [real, ...settings.recent.filter((p) => p !== real)].slice(0, 12);
    saveSettings();
    vision = new Vision({ dir: join(wsDir(), "vision"), emit: send, settings: () => settings });
    const last = listConvs()[0];
    if (last) openConversation(last.id);
    else newConversation();
    send({ type: "folder" });
  }
  const sharedRoot = () => join(HOME(), "shared");
  const isSharedDir = (p) => { try { return realpathSync(p).startsWith(realpathSync(sharedRoot()) + "/"); } catch { return false; } };
  function newConversation() {
    if (!ws) throw Error("先にフォルダを開いてください");
    const id = Date.now().toString(36) + randomBytes(2).toString("hex");
    conv = { id, title: "新しい会話", created: new Date().toISOString(), session: randomUUID(), started: false, messages: [], usage: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, turns: 0 } };
    saveConv();
    loadWorld();
    send({ type: "conversation" });
  }
  function openConversation(id) {
    const c = json(convFile(String(id).replace(/[^a-z0-9]/g, "")), null);
    if (!c) throw Error("会話が見つかりません");
    conv = c;
    loadWorld();
    send({ type: "conversation" });
  }
  function loadWorld() {
    world = new World(join(wsDir(), "worlds", conv.id + ".json"));
    world.on((what) => send({ type: "world", what }));
  }

  /* ---------- the stage: a scene whose data may be computed by catalog parts ---------- */
  let partsCache = null;
  const parts = async () => (partsCache ??= { tools: await import("../modules/tools.js"), library: await import("../modules/library.js"), families: await import("../modules/families.js"), catalog: await import("../modules/catalog.js") });
  async function resolvedScene() {
    const s = world?.data.scene;
    if (!s) return null;
    const views = [];
    for (const v of s.views || []) {
      if (v && v.data && typeof v.data === "object" && !Array.isArray(v.data) && "expr" in v.data) {
        try {
          const P = await parts();
          views.push({ ...v, data: await P.library.valueOf(P.library.library(), v.data.expr), computed: true });
        } catch (e) {
          views.push({ ...v, data: null, error: String(e.message || e).slice(0, 300) });
        }
      } else views.push(v);
    }
    return { ...s, views };
  }
  const sceneOut = async () => send({ type: "scene", scene: await resolvedScene() });

  // A part's decision changed on the stage: every place the scene uses that part is rewritten and recomputed here.
  async function changeOption({ ref, axis, option }) {
    const P = await parts();
    const p = P.families.parseRef(ref);
    const F = p && P.catalog.catalog().family(p.id + "@" + p.version);
    if (!F) throw Error("部品が見つかりません: " + ref);
    const next = P.families.variantRef(F, P.families.choiceFor(F, { ...p.opt, [axis]: option }));
    const same = (s) => {
      if (typeof s !== "string") return false;
      const q = P.families.parseRef(s);
      return q && q.id === p.id && q.version === p.version && P.families.variantRef(F, P.families.choiceFor(F, q.opt)) === P.families.variantRef(F, P.families.choiceFor(F, p.opt));
    };
    const walk = (x) => (Array.isArray(x) ? x.map(walk) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : same(x) ? next : x);
    const s = world.data.scene;
    s.views = (s.views || []).map((v) => (v.data && v.data.expr !== undefined ? { ...v, data: { expr: walk(v.data.expr) } } : v));
    s.parts = (s.parts || []).map((r) => (same(r) ? next : r));
    s.flow = (s.flow || []).map((f) => (same(f.part) ? { ...f, part: next } : f));
    world.changed("scene");
    await sceneOut();
    return next;
  }
  async function axesOf(ref) {
    const P = await parts();
    const p = P.families.parseRef(ref);
    const F = p && P.catalog.catalog().family(p.id + "@" + p.version);
    if (!F) throw Error("部品が見つかりません: " + ref);
    const choice = P.families.choiceFor(F, p.opt);
    return { family: F.id + "@" + F.version, title: F.title, summary: F.summary, ref: P.families.variantRef(F, choice), axes: F.axes.map((a, i) => ({ name: a.name, title: a.title, chosen: a.options[choice[i]].name, options: a.options.map((o) => ({ name: o.name, is: o.is || "" })) })) };
  }

  /* ---------- what the cloud model's app hands do ---------- */
  const app = {
    async showScene(a) {
      const bad = (a.views || []).filter((v) => !VIEW_TYPES.includes(v.type)).map((v) => v.type);
      if (bad.length) return fail("unknown view types: " + bad.join(", ") + ". Use: " + VIEW_TYPES.join(", "));
      world.data.scene = { title: a.title, views: a.views, parts: a.parts || [], flow: a.flow || [], at: new Date().toISOString() };
      world.changed("scene");
      const s = await resolvedScene();
      send({ type: "scene", scene: s });
      const errors = s.views.filter((v) => v.error).map((v) => (v.title || v.type) + ": " + v.error);
      return errors.length ? { ...text("scene shown, but these views could not be computed: " + errors.join("; ")), isError: false } : text("scene shown with " + s.views.length + " view(s)");
    },
    async partsSearch(a) {
      return text((await parts()).tools.searchText(a.query, { field: a.field ?? null, limit: Math.min(30, a.limit ?? 12) }));
    },
    async partsDescribe(a) {
      return text((await parts()).tools.describeText(a.ref));
    },
    async partsTry(a) {
      const P = await parts();
      return text({ value: await P.library.valueOf(P.library.library(), typeof a.expr === "string" && /^\s*[[{"]/.test(a.expr) ? JSON.parse(a.expr) : a.expr) });
    },
    // One option added to a catalog family by the local model chosen in the settings; the cloud reads only the result.
    async partsExtend(a) {
      const { extendFamily } = await import("../modules/extend.js");
      // a family is extended by a model on this Mac: the implementer when it is one, else the last one chosen
      const model = isClaudeModel(settings.localModel) ? settings.extendModel : settings.localModel;
      if (!model) return fail("parts_extend needs a model on this Mac: ask the person to choose one as the implementer once (Settings)");
      send({ type: "extend", phase: "start", family: a.family, axis: a.axis, option: a.option });
      try {
        const result = await extendFamily(a, { model });
        send({ type: "extend", phase: "done", result });
        return text(result);
      } catch (err) {
        send({ type: "extend", phase: "done", error: err.message });
        throw err;
      }
    },
    delegateChecks() {
      const c = D.readChecks(ws.path);
      return text(Object.keys(c).length ? c : "no checks yet: ask the person to add one in the app (Settings › Checks)");
    },
    async delegateStart(a, turn) {
      // an implementer on this Mac must be there: said now, to the designer, instead of a job that fails later
      if (!isClaudeModel(settings.localModel)) {
        const have = await localModels(), tag = (m) => (String(m).includes(":") ? m : m + ":latest");
        if (!have.map(tag).includes(tag(settings.localModel))) return fail(`the implementer ${settings.localModel} is not on this Mac (Ollama has ${have.length ? have.join(", ") : "no models, or is not running"}). Ask the person to choose an implementer in Settings: a model on this Mac, or a Claude model.`);
      }
      const s = D.start({ ...a, repo: ws.path, model: settings.localModel, web: !!settings.webImplementer });
      if (turn?.conv) jobOwner.set(s.id, turn.conv);
      send({ type: "jobs" });
      const stageParts = [];
      const scene = world?.data?.scene;
      if (scene?.parts) for (const p of scene.parts) if (!stageParts.includes(p)) stageParts.push(p);
      if (scene?.flow) for (const step of scene.flow) {
        const p = step?.parts;
        if (p && !stageParts.includes(p)) stageParts.push(p);
      }
      const carried = new Set();
      for (const job of D.jobs(200).filter((j) => j.repo === ws.path)) {
        const full = D.readJob(job.id);
        for (const p of full?.parts ?? []) carried.add(p);
      }
      const missing = stageParts.filter((p) => !carried.has(p));
      if (missing.length) {
        return text({ ...s, notice: "The stage uses catalog parts that no job carries yet: " + missing.join(", ") + ". Give each to the job that implements it (parts), or tell the person why it is not used." });
      }
      return text(s);
    },
    delegateUpdate(a) {
      const { id, ...patch } = a;
      D.updateJob(id, patch);
      const s = D.resume(id);
      send({ type: "jobs" });
      return text(s);
    },
    delegateStatus: (a) => text(D.status(a.id)),
    delegateDiff: (a) => text(D.diff(a.id) || "(no change)"),
    delegateStop: (a) => text(D.stop(a.id)),
    // One question with answers the person can press; the turn ends and the answer comes as the person's next message.
    askPerson(a, turn) {
      const options = (Array.isArray(a.options) ? a.options : []).map((x) => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
      if (!String(a.question || "").trim() || options.length < 2) return fail("not asked: give one question and 2 to 4 short answers");
      if (!turn?.asks) return fail("this turn cannot ask the person");
      turn.asks.push({ role: "ask", text: String(a.question).trim().slice(0, 500), options, at: new Date().toISOString() });
      return text("asked: end your turn now (one short sentence at most); the person's answer comes as their next message");
    },
    // where everything on the stage came from, with the person's quotes looked up in what they said (lib/provenance.js)
    async checkSources() {
      const { check, report } = await import("../provenance.js");
      const personText = (conv?.messages || []).filter((m) => m.role === "user").map((m) => m.text || "").join("\n");
      let hasPart = () => false;
      try { const { catalog } = await import("../modules/catalog.js"); const c = catalog(); hasPart = (id) => c.latest.has(id); } catch {}
      const r = check(world.data, personText, hasPart);
      world.data.provenance = { at: new Date().toISOString(), count: r.count };
      send({ type: "state" });
      return text(report(r));
    },
    // What the idea needs that no hand can do yet, and how the stage stands it in meanwhile. Kept for the person (the
    // folder's own list) and for kuron's growth (one list across folders): the hands kuron lacks, in the models' words.
    reportMissing(a) {
      const what = String(a.what || "").trim().slice(0, 300);
      if (!what) return fail("not kept: say what the idea needs that no hand can do");
      const row = { at: new Date().toISOString(), folder: ws?.path ?? null, what, why: String(a.why || "").trim().slice(0, 600), standIn: String(a.standIn || "").trim().slice(0, 400) };
      for (const file of [join(HOME(), "missing.jsonl"), join(homedir(), ".kuron", "missing.jsonl")]) {
        try {
          mkdirSync(dirname(file), { recursive: true });
          appendFileSync(file, JSON.stringify(row) + "\n");
        } catch {}
      }
      send({ type: "missing", row });
      return text("kept: " + what + (row.standIn ? " (stood in: " + row.standIn + ")" : "") + ". Go on with the rest of the idea.");
    },
    visionFrames(a) {
      if (!vision?.running && !vision?.keyframes.length) return fail("the screen recorder is not running");
      const got = vision.forCloud(a.count);
      send({ type: "vision", stats: vision.stats() });
      if (got.refused) return fail(got.refused);
      if (got.text) return text(got.text);
      return { content: [{ type: "text", text: got.images.length + " frame(s), about " + got.tokens + " image tokens" }, ...got.images.map((f) => ({ type: "image", mimeType: "image/jpeg", data: f.data }))] };
    },
  };

  /* ---------- a turn of the cloud model, through Claude Code (the person's subscription) ---------- */
  function contextLine() {
    const jobs = ws ? jobsOfConv(D.jobs(200).filter((j) => j.repo === ws.path)) : [];
    const open = jobs.filter((j) => !["passed", "undone", "stopped", "failed"].includes(j.state));
    return `[kuron] folder: ${ws.path} · stage: ${world?.data.scene?.title || world?.data.name || "(empty)"} · jobs open: ${open.length} · recorder: ${vision?.running ? vision.cfg.mode : "off"} · implementer (writes the jobs; "the local model" in your instructions): ${settings.localModel}${settings.webImplementer ? " (may search the web)" : ""}${settings.webDesigner ? " · you may search the web" : ""}`;
  }
  // When the designer moves between Claude and a model on this Mac, the conversation goes on in a new Claude Code
  // session (the two cannot read each other's turns), which is given the conversation so far as text.
  function digest(c) {
    const lines = (c.messages || []).filter((m) => ["user", "assistant", "kuron"].includes(m.role) && m.text).slice(-16)
      .map((m) => `${m.role === "assistant" ? "DESIGNER" : m.role === "kuron" ? "KURON" : "PERSON"}: ${String(m.text).replace(/\s+/g, " ").slice(0, 700)}`);
    return lines.length ? "EARLIER IN THIS CONVERSATION (another designer model answered these turns; you do not have its tool calls, so read the stage with mcp__kuron__overview when you need it):\n" + lines.join("\n") : "";
  }
  function chatTurn(c, message, { kind = "user" } = {}) {
    if (chats.has(c.id)) {
      // One turn at a time per conversation; a notice from Kuron waits for the running one to end.
      if (kind === "kuron") pending.set(c.id, [...(pending.get(c.id) || []), message]);
      else throw Error("前の返答を待っています");
      return;
    }
    const turnId = randomUUID(),
      wsId = ws.id;
    const designer = settings.cloudModel,
      local = !isClaudeModel(designer),
      backend = local ? "local" : "claude";
    let carry = "";
    if (c.started && (c.backend || "claude") !== backend) {
      c.session = randomUUID();
      c.started = false;
      c.usage.sessionCost = 0;
      carry = digest(c);
    }
    c.backend = backend;
    // a stage someone else shared: only the stage's hands, no file tools, no web (SHARED_PROMPT)
    const shared = !!c.shared,
      role = shared ? "shared" : "chat";
    // web search: Claude Code's own search for a Claude designer, kuron's web hands for a model on this Mac
    const web = !shared && local && !!settings.webDesigner,
      tools = shared ? [] : ["Read", "Glob", "Grep", ...(!local && settings.webDesigner ? ["WebSearch", "WebFetch"] : [])];
    const hands = [...handsFor(role), ...(web ? handsFor("web") : [])];
    const turn = { role, web, world, conv: c.id, images: [], calls: [], asks: [], emit: send };
    turns.set(turnId, turn);
    const mcp = { mcpServers: { kuron: { command: process.execPath, args: [BIN, "hands", "--url", hostUrl, "--turn", turnId, "--role", role, ...(web ? ["--web"] : [])] } } };
    const system = CHAT_PROMPT + (shared ? "\n" + SHARED_PROMPT : c.origin ? "\n" + ORIGIN_PROMPT : "");
    const args = [
      "-p",
      "--model",
      designer,
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--mcp-config",
      JSON.stringify(mcp),
      "--strict-mcp-config",
      "--tools",
      tools.join(","),
      "--allowedTools",
      [...tools, ...hands.map((h) => "mcp__kuron__" + h.name)].join(","),
      "--add-dir",
      ws.path,
      ...(local ? ["--system-prompt", LOCAL_PREFACE + "\n\n" + system] : ["--append-system-prompt", system]),
      ...(c.started ? ["--resume", c.session] : ["--session-id", c.session]),
      ...(local ? [] : ["--effort", settings.cloudEffort]),
    ];
    const reply = { role: "assistant", text: "", tools: [], at: new Date().toISOString(), ...(local ? { local: true } : {}) };
    const proc = spawn(process.env.KURON_CLAUDE || "claude", args, { cwd: ws.path, env: { ...process.env, PATH: (process.env.PATH || "") + ":/opt/homebrew/bin:/usr/local/bin", ...(local ? localEnv(designer) : {}) } });
    chats.set(c.id, proc);
    send({ type: "chat-start", conv: c.id });
    let buf = "",
      sawDelta = false,
      err = "",
      result = null;
    const onLine = (line) => {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      if (ev.type === "system" && ev.subtype === "init") {
        c.started = true;
        saveConv();
      } else if (ev.type === "stream_event" && ev.event?.type === "content_block_delta" && ev.event.delta?.type === "text_delta") {
        sawDelta = true;
        reply.text += ev.event.delta.text;
        send({ type: "chat-delta", conv: c.id, text: ev.event.delta.text });
      } else if (ev.type === "stream_event" && ev.event?.type === "message_start" && reply.text && !reply.text.endsWith("\n\n")) {
        reply.text += "\n\n";
        send({ type: "chat-delta", conv: c.id, text: "\n\n" });
      } else if (ev.type === "assistant") {
        for (const b of ev.message?.content || []) {
          if (b.type === "tool_use") {
            const t = { name: String(b.name).replace(/^mcp__kuron__/, ""), input: brief(b.input) };
            reply.tools.push(t);
            send({ type: "chat-tool", conv: c.id, tool: t });
          } else if (b.type === "text" && !sawDelta && b.text) {
            reply.text += (reply.text ? "\n\n" : "") + b.text;
            send({ type: "chat-delta", conv: c.id, text: b.text });
          }
        }
      } else if (ev.type === "result") result = ev;
    };
    proc.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        onLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    proc.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    proc.on("error", (e) => (err += "claude を起動できません: " + e.message));
    proc.on("close", (code) => {
      if (buf.trim()) onLine(buf.trim());
      // the skeleton gives way to the designer's stage: a skeleton screen the designer did not define again is removed
      if (world?.data?.skeleton) { delete world.data.skeleton; world.data.screens = (world.data.screens || []).filter((sc) => !(sc.parts || []).length || !(sc.parts || []).every((p) => p.skeleton)); for (const sc of world.data.screens) for (const p of sc.parts || []) delete p.skeleton; world.changed("state"); }
      chats.delete(c.id);
      turns.delete(turnId);
      if (result) {
        const u = result.usage || {};
        // Claude Code's total_cost_usd covers the whole resumed session (every earlier turn is included), so a turn's
        // own cost is the difference from the session's last figure; the model that actually answered is kept.
        // a model on this Mac costs nothing (Claude Code prices an unknown model as if it were one of its own)
        reply.usage = { in: u.input_tokens || 0, out: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, cost: local ? 0 : Math.max(0, (result.total_cost_usd || 0) - (c.usage.sessionCost || 0)) };
        c.usage.sessionCost = result.total_cost_usd || 0;
        reply.models = Object.keys(result.modelUsage || {});
        for (const k of ["in", "out", "cacheRead", "cacheWrite", "cost"]) c.usage[k] = (c.usage[k] || 0) + reply.usage[k];
        c.usage.models = [...new Set([...(c.usage.models || []), ...reply.models])];
        c.usage.turns = (c.usage.turns || 0) + 1;
        if (!reply.text && result.result) reply.text = String(result.result);
        if (result.is_error) reply.error = String(result.result || "error").slice(0, 400);
      } else reply.error = (code === null ? "止めました" : "返答がありませんでした") + (err ? ": " + err.trim().split("\n").slice(-3).join(" ").slice(0, 300) : "");
      c.messages.push(reply);
      // a question the designer asked (ask_person) comes after its reply, with the answers the person can press
      for (const q of turn.asks) c.messages.push(q);
      if (c.title === "新しい会話") c.title = String(c.messages.find((m) => m.role === "user")?.text || "会話").replace(/^IMPLEMENT\s*/, "").slice(0, 40);
      if (conv && conv.id === c.id) conv = c;
      save(join(HOME(), "ws", wsId, "conversations", c.id + ".json"), { ...c, updated: new Date().toISOString() });
      send({ type: "chat-done", conv: c.id, message: reply, usage: c.usage });
      const next = pending.get(c.id);
      if (next?.length) {
        pending.delete(c.id);
        kuronSays(c, next.join("\n\n"));
      }
    });
    proc.stdin.end(contextLine() + "\n\n" + (carry ? carry + "\n\n" : "") + message);
  }
  const brief = (input) => {
    const s = JSON.stringify(input ?? {});
    return s.length > 160 ? s.slice(0, 157) + "…" : s;
  };
  function exportStage() {
    if (!ws || !world || !world.data || !world.data.screens) return [];
    const folder = ws.path;
    const stageDir = join(folder, ".kuron", "stage");
    rmSync(stageDir, { recursive: true, force: true });
    mkdirSync(stageDir, { recursive: true });
    const included = new Set();
    function include(html, depth) {
      if (depth >= 4) return html;
      return html.replace(/<([a-zA-Z][\w-]*)\b[^>]*?\bdata-include\s*=\s*"([^"]*)"[^>]*>\s*<\/\1\s*>/g, (match, name, value) => {
        included.add(value);
        const v = world.data.values ? world.data.values[value] : undefined;
        if (typeof v === "string") return include(v, depth + 1);
        return "";
      });
    }
    const pages = [];
    const seen = new Map();
    const pageNames = new Set();
    for (const screen of world.data.screens) {
      for (const part of screen.parts || []) {
        if (part && part.kind === "page" && typeof part.value === "string" && !pageNames.has(part.value)) {
          pageNames.add(part.value);
          const v = world.data.values ? world.data.values[part.value] : undefined;
          if (typeof v === "string") pages.push({ name: part.value, text: v });
        }
      }
    }
    const used = new Map();
    const pageFiles = {};
    const paths = [];
    for (const p of pages) {
      let slug = p.name.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40);
      let file = "page-" + slug + ".html";
      let n = 2;
      while (used.has(file)) {
        file = "page-" + slug + "-" + n + ".html";
        n++;
      }
      used.set(file, true);
      pageFiles[p.name] = file;
      writeFileSync(join(stageDir, file), include(p.text, 0), "utf8");
      paths.push(".kuron/stage/" + file);
    }
    const screens = { screens: world.data.screens, pages: pageFiles };
    save(join(stageDir, "screens.json"), screens);
    paths.push(".kuron/stage/screens.json");
    const values = {};
    if (world.data.values) {
      for (const [k, v] of Object.entries(world.data.values)) {
        if (pageNames.has(k)) continue;
        if (included.has(k)) continue;
        if (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v.length <= 2000)) values[k] = v;
      }
    }
    const collections = {};
    if (world.data.collections) {
      for (const [k, arr] of Object.entries(world.data.collections)) {
        if (Array.isArray(arr)) collections[k] = arr.slice(0, 5);
      }
    }
    save(join(stageDir, "data.json"), { values, collections });
    paths.push(".kuron/stage/data.json");
    return paths;
  }

  // the spec (lib/spec.js): the stage written out for whoever builds it, with its pages as HTML and its data, in Downloads
  function specExport() {
    if (!ws || !world || !world.data) throw Error("先にフォルダを開いてください");
    const d = world.data;
    if (!(d.screens || []).length) throw Error("まだ舞台に画面がありません");
    const stem = String(d.name || conv?.title || "stage").replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 60) || "stage";
    const base = process.env.KURON_SHARE_OUT || join(homedir(), "Downloads");
    let dir = join(base, stem + " spec");
    for (let n = 2; existsSync(dir); n++) dir = join(base, stem + " spec " + n);
    mkdirSync(join(dir, "pages"), { recursive: true });
    // pages, with what they include written in
    const values = d.values || {}, pageFiles = {}, used = new Set();
    const inc = (html, depth) => depth >= 4 ? html : html.replace(/<([a-zA-Z][\w-]*)\b[^>]*?\bdata-include\s*=\s*"([^"]*)"[^>]*>\s*<\/\1\s*>/g, (m, tag, v) => (typeof values[v] === "string" ? inc(values[v], depth + 1) : ""));
    for (const sc of d.screens) for (const p of sc.parts || []) {
      if (p?.kind !== "page" || typeof values[p.value] !== "string" || pageFiles[p.value]) continue;
      let f = p.value.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) + ".html";
      for (let n = 2; used.has(f); n++) f = p.value.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) + "-" + n + ".html";
      used.add(f); pageFiles[p.value] = f;
      writeFileSync(join(dir, "pages", f), `<!doctype html><meta charset="utf-8"><title>${p.value}</title>\n` + inc(values[p.value], 0), "utf8");
    }
    const said = (conv?.messages || []).filter((m) => m.role === "user" && !/^IMPLEMENT /.test(m.text || "")).map((m) => String(m.text || "").replace(/\n\n\[(kuron|画面の様子|舞台で印を付けたところ)[\s\S]*$/, "").trim()).filter(Boolean).slice(0, 30);
    let missing = [];
    try { missing = readFileSync(join(HOME(), "missing.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.folder === ws.path); } catch {}
    const text = specOf(d, { title: conv?.title || "", said, missing, pageFiles });
    writeFileSync(join(dir, "SPEC.md"), text, "utf8");
    save(join(dir, "data.json"), { values: Object.fromEntries(Object.entries(values).filter(([k, v]) => !pageFiles[k] && !(typeof v === "string" && /<\w/.test(v)))), collections: d.collections || {}, moves: d.moves || {}, timers: d.timers || [] });
    return { path: dir, file: join(dir, "SPEC.md"), pages: Object.keys(pageFiles).length, bytes: text.length };
  }

  // pictures the person put in the conversation: kept in the folder (.kuron/attachments), so the designer reads them
  // with Read like any file, and the conversation shows them again
  function keepPictures(list) {
    const out = [];
    for (const [i, u] of (Array.isArray(list) ? list : []).slice(0, 6).entries()) {
      const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(u || ""));
      if (!m) continue;
      const buf = Buffer.from(m[2], "base64");
      if (buf.length > 12e6) continue;
      const name = `${conv.id}-${Date.now().toString(36)}-${i + 1}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
      const dir = join(ws.path, ".kuron", "attachments");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, name), buf);
      out.push(".kuron/attachments/" + name);
    }
    return out;
  }
  function userSays(textIn, { implement = false, images = [] } = {}) {
    if (!ws || !conv) throw Error("先にフォルダを開いてください");
    let message = String(textIn || "").trim();
    const pics = keepPictures(images);
    if (!message && !implement && !pics.length) throw Error("空の発言です");
    if (!message && pics.length) message = "（画像）";
    if (pics.length) message += `\n\n[kuron] The person attached ${pics.length} picture${pics.length > 1 ? "s" : ""}; look at ${pics.length > 1 ? "them" : "it"} with Read: ${pics.map((x) => join(ws.path, x)).join(", ")}`;
    if (implement && conv.shared) throw Error("共有された舞台は、自分の舞台として取り込んでから実装に進めます");
    if (implement) message = "IMPLEMENT " + (message || "今の舞台の内容で実装して");
    const byHand = conv.handEdits;
    if (byHand?.length) {
      conv.handEdits = [];
      message += "\n\n[kuron] " + editNotice(byHand);
    }
    // What the recorder may hand over goes with the message, as the routing allows.
    if (vision?.running && vision.cfg.mode === "local-text") {
      const got = vision.forCloud(4);
      if (got.text) message += "\n\n[画面の様子（ローカルのモデルの説明）]\n" + got.text;
    }
    if (implement) {
      const paths = exportStage();
      if (paths.length) message += "\n\n[kuron] The stage the person approved is written to " + paths.join(", ") + ". Give a job the pages it implements as context.";
    }
    message += sceneNote();
    conv.messages.push({ role: "user", text: message, at: new Date().toISOString(), ...(pics.length ? { images: pics } : {}) });
    saveConv();
    // A message can arrive from elsewhere (a script, another window): tell the page now, so it shows before the reply.
    send({ type: "conversation" });
    const first = !implement && settings.skeletonModel && world && emptyStage(world.data);
    chatTurn(conv, message);
    if (first) sketch(conv, String(textIn || "").trim()).catch(() => {});
  }
  // the skeleton: a small model's rough layout, put on the stage unless the designer has already drawn something
  async function sketch(c, words) {
    const w = world, t0 = Date.now();
    let model = settings.skeletonModel;
    // auto: Claude Haiku when the person uses Claude (fast and right more often), else the local model measured best as a designer
    if (model === "auto") {
      if (isClaudeModel(settings.cloudModel)) model = "claude-haiku-5-5";
      else { try { const { bestFor } = await import("../models.js"); model = bestFor("designer") || settings.cloudModel; } catch { model = settings.cloudModel; } }
    }
    const r = await chat({ model, system: SKELETON_PROMPT, user: words, schema: SKELETON_SCHEMA, effort: "medium", timeoutMs: 120000, temperature: 0.2 });
    const sk = normalize(r && r.value);
    if (!sk || w !== world || conv !== c || !emptyStage(w.data)) return;
    w.data.screens = sk.screens;
    if (sk.name && !w.data.name) w.data.name = sk.name;
    if (sk.lang && !w.data.lang) w.data.lang = sk.lang;
    w.data.skeleton = { at: new Date().toISOString(), model, ms: Date.now() - t0 };
    w.changed("state");
    const s = ((Date.now() - t0) / 1000).toFixed(1);
    const note = (/^en/i.test(sk.lang || "") ? `A first rough shape is on the stage (${sk.screens.length} screens, ${model}, ${s} s). The designer is filling it in; say now if the direction is wrong.` : `骨組みを出しました（${sk.screens.length} 画面、${model}、${s} 秒）。中身は設計役が埋めています。方向が違えば、今のうちに言ってください。`);
    c.messages.push({ role: "kuron", text: note, at: new Date().toISOString() });
    save(join(HOME(), "ws", ws.id, "conversations", c.id + ".json"), c);
    send({ type: "chat-kuron", conv: c.id, text: note });
    send({ type: "state" });
  }
  // How each 3D scene drew on the person's screen (ui/parts.js tells it): the designer hears it without the person
  // having to look. A failure is told at once (at most twice per scene and conversation); a scene that drew is told
  // with the person's next message.
  const sceneStatus = new Map(); // value -> { ok, error, fps, ms, told, failures }
  function sceneReport(b) {
    const value = String(b.value || "").slice(0, 80); if (!value || !conv) return { ok: true };
    const prev = sceneStatus.get(value) || { failures: 0 };
    const now = { ...prev, ok: !!b.ok, error: b.ok ? null : String(b.error || "").slice(0, 600), fps: b.fps ?? null, ms: b.ms ?? null, scale: b.scale ?? null, at: Date.now(), told: prev.ok === !!b.ok && prev.error === (b.ok ? null : String(b.error || "").slice(0, 600)) ? prev.told : false };
    sceneStatus.set(value, now);
    { const line = `${new Date().toISOString()} scene ${value}: ${now.ok ? "drawn " + (now.fps ?? "?") + " fps, gpu " + (now.ms ?? "?") + " ms, scale " + (now.scale ?? "?") : "failed: " + now.error}`; log(line); try { writeFileSync(join(HOME(), "scene-status.log"), line + "\n", { flag: "a" }) } catch {} }
    if (!now.ok && !now.told && now.failures < 2) {
      now.told = true; now.failures++;
      kuronSays(conv, `The 3D scene "${value}" could not be drawn on the person's screen: ${now.error}. Fix the declaration (set_scene) if it is the cause; if the screen itself cannot draw it, say so and stand it in with what the hands allow. The person did not need to look.`);
    }
    return { ok: true };
  }
  function sceneNote() {
    const lines = [];
    for (const [v, s2] of sceneStatus) if (!s2.told) { s2.told = true; lines.push(s2.ok ? `the 3D scene "${v}" is drawn on the person's screen (${s2.fps ?? "?"} fps, render scale ${s2.scale ?? "?"})` : `the 3D scene "${v}" failed to draw: ${s2.error}`); }
    return lines.length ? "\n\n[kuron] " + lines.join("; ") + "." : "";
  }
  function kuronSays(c, message) {
    c.messages.push({ role: "kuron", text: message, at: new Date().toISOString() });
    save(join(HOME(), "ws", ws.id, "conversations", c.id + ".json"), c);
    send({ type: "chat-kuron", conv: c.id, text: message });
    chatTurn(c, "KURON: " + message, { kind: "kuron" });
  }

  /* ---------- sharing stages (kuron 形式, web/stage-format.js) ---------- */
  // Written where downloads go: only the stage (never the conversation, costs, the folder or the record of presses).
  // Any idea can be written, the open one or one on the home page (folder, id). The maker's name is required: whose idea a
  // stage is stays with it, and a stage that came from someone else keeps its earlier makers (the idea's owner first).
  const APP_VERSION = "kuron " + (json(join(ROOT, "package.json"), {}).version || "");
  function stored(folder, id) {
    if (!folder) return { data: world?.data, c: conv };
    const dir = join(HOME(), "ws", createHash("sha256").update(realpathSync(folder)).digest("hex").slice(0, 16));
    const cid = String(id || "").replace(/[^a-z0-9]/g, "");
    const c = json(join(dir, "conversations", cid + ".json"), null), data = json(join(dir, "worlds", cid + ".json"), null);
    if (!c || !data) throw Error("その舞台が見つかりません");
    return { data, c };
  }
  function shareExport(b) {
    const { data, c } = stored(b.folder, b.id);
    if (!data || !c) throw Error("先にフォルダを開いてください");
    if (!(data.screens || []).length) throw Error("まだ舞台に画面がありません");
    const by = String(b.by || "").trim().slice(0, 60);
    if (!by) throw Error("作った人として出す名前を入れてください（共有した舞台が誰のアイデアかを残すため）");
    settings.shareName = by;
    saveSettings();
    const stage = stageOf(data, { by, note: b.note, from: c.origin || c.shared || null, app: APP_VERSION });
    const dir = process.env.KURON_SHARE_OUT || join(homedir(), "Downloads");
    mkdirSync(dir, { recursive: true });
    const stem = String(data.name || c.title || "stage").replace(/[\/\\:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 60) || "stage";
    let path = join(dir, stem + ".kuron.json");
    for (let n = 2; existsSync(path); n++) path = join(dir, stem + "-" + n + ".kuron.json");
    const text = JSON.stringify(stage, null, 1);
    writeFileSync(path, text);
    return { path, bytes: text.length, summary: stageSummary(stage) };
  }
  // Opened apart: its own empty folder under the app's data, a conversation marked shared (see chatTurn).
  async function shareOpen(b) {
    let text = null, source = "";
    if (typeof b.text === "string") (text = b.text), (source = String(b.name || "ファイル").slice(0, 80));
    else if (typeof b.url === "string" && b.url.trim()) (text = await fetchText(b.url.trim())), (source = new URL(b.url.trim()).host);
    else if (typeof b.path === "string" && b.path.trim()) {
      const p = b.path.trim();
      if (!isAbsolute(p) || !existsSync(p) || !statSync(p).isFile() || !/\.json$/i.test(p)) throw Error("共有ファイル（.kuron.json）が見つかりません: " + p);
      if (statSync(p).size > 3_000_000) throw Error("ファイルが大きすぎます（3 MB まで）");
      (text = readFileSync(p, "utf8")), (source = basename(p));
    } else throw Error("共有ファイルか、そのアドレスを渡してください");
    const r = readStage(text);
    if (!r.stage) throw Error("この共有ファイルは開けません: " + r.problems.slice(0, 4).join("; "));
    // a stage from another kuron still opens: each part must be one the designer could have written, else it is left out
    const def = HANDS.find((h) => h.name === "define_screen").input, part = def.properties.parts.items, frames = def.properties.frame.enum;
    r.stage.screens = r.stage.screens.map((sc) => {
      const parts = (sc.parts || []).filter((p) => !shapeProblems(part, p).length);
      if (parts.length < (sc.parts || []).length) r.notes.push(`${sc.name}: ${(sc.parts || []).length - parts.length} part(s) this kuron cannot draw were left out`);
      return { ...sc, device: typeof sc.device === "string" && sc.device ? sc.device : "端末", frame: frames.includes(sc.frame) ? sc.frame : "website", parts };
    });
    const sha = createHash("sha256").update(JSON.stringify(r.stage)).digest("hex").slice(0, 12);
    const dir = join(sharedRoot(), sha);
    mkdirSync(dir, { recursive: true });
    openFolder(dir);
    if (!conv.shared) {
      world.data = { ...world.data, ...r.stage };
      world.changed("world");
      conv.shared = { name: r.stage.name, by: r.meta.by, note: r.meta.note, made: r.meta.made, credits: r.meta.credits, owner: ownerOf(r.meta), app: r.meta.app, version: r.meta.version, source, sha, at: new Date().toISOString(), dropped: r.dropped, notes: r.notes.slice(0, 12) };
      conv.title = "共有: " + r.stage.name;
      saveConv();
      send({ type: "conversation" });
    }
    return { ok: true, name: r.stage.name, owner: ownerOf(r.meta), dropped: r.dropped, notes: r.notes, summary: stageSummary(r.stage) };
  }
  // Taken in as the person's own stage, in one of their folders: a new conversation that remembers where it came from.
  function shareAdopt(b) {
    if (!conv?.shared || !world) throw Error("共有された舞台を開いてから取り込んでください");
    const target = typeof b.folder === "string" && b.folder ? b.folder : settings.recent.find((p) => existsSync(p) && !isSharedDir(p));
    if (!target) throw Error("取り込む先のフォルダを選んでください");
    if (isSharedDir(target)) throw Error("共有された舞台のフォルダには取り込めません");
    const data = JSON.parse(JSON.stringify(world.data)), from = conv.shared;
    openFolder(target);
    newConversation();
    world.data = { ...world.data, ...data };
    world.changed("world");
    conv.origin = { name: from.name, by: from.by, made: from.made, credits: from.credits || [], owner: from.owner || ownerOf(from), sha: from.sha, at: new Date().toISOString() };
    conv.title = from.name;
    saveConv();
    send({ type: "conversation" });
    return { ok: true, folder: ws.path };
  }

  /* ---------- reverse mode: an existing program as a stage (REVERSE_PROMPT) ---------- */
  // A map of the folder's code for the designer, read mechanically (no model): the files git knows (or a walk), without
  // vendored, generated or binary ones, grouped by folder, with each file's size, whether it is a test, and its first
  // comment. Written to .kuron/map.md in the folder.
  const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|vendor|coverage|\.next|target|__pycache__|\.venv|\.kuron)(\/|$)|\.min\.(js|css)$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$/;
  const SOURCE = /\.(js|mjs|cjs|ts|tsx|jsx|vue|svelte|py|rb|go|rs|java|kt|swift|cs|php|html|css|scss|sql|json|ya?ml|toml|md)$/i;
  const FIRST = /^(?:#!.*\n)?\s*(?:\/\/+|#+|\/\*+|<!--|\*)\s?(.+)/;
  function buildMap(root) {
    let files = [];
    try {
      files = execFileSync("git", ["-C", root, "ls-files", "-co", "--exclude-standard"], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean);
    } catch {
      const walk = (dir, rel = "") => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const r = rel ? rel + "/" + e.name : e.name;
          if (SKIP.test(r)) continue;
          if (e.isDirectory()) { if (files.length < 20000) walk(join(dir, e.name), r); }
          else files.push(r);
        }
      };
      walk(root);
    }
    files = files.filter((f) => !SKIP.test(f) && SOURCE.test(f)).sort();
    const shown = files.slice(0, 3000), groups = new Map(), tests = [];
    for (const f of shown) {
      const g = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : ".";
      let size = 0, first = "";
      try {
        size = statSync(join(root, f)).size;
        first = ((FIRST.exec(readFileSync(join(root, f), "utf8").slice(0, 1200)) || [])[1] || "").replace(/\*\/|-->/g, "").trim().slice(0, 140);
      } catch {}
      const isTest = /(^|\/)(tests?|spec|__tests__)\/|[._-](test|spec)\.[a-z]+$/i.test(f);
      if (isTest) tests.push(f);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(`- ${f} (${size < 1024 ? size + " B" : Math.round(size / 1024) + " KB"})${isTest ? " [test]" : ""}${first ? ": " + first : ""}`);
    }
    let pkg = null;
    try { pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); } catch {}
    const lines = ["# Map of this folder (made by kuron for reverse mode)", "", `${files.length} source files in ${groups.size} folders${files.length > shown.length ? ` (the first ${shown.length} are listed)` : ""}; ${tests.length} test files. Vendored, generated and binary files are left out.`, ""];
    if (pkg) lines.push("## package.json", "", `- name: ${pkg.name || ""}${pkg.main ? ", main: " + pkg.main : ""}`, ...Object.entries(pkg.scripts || {}).slice(0, 20).map(([k, v]) => `- script ${k}: ${String(v).slice(0, 160)}`), "");
    if (tests.length) lines.push("## Tests", "", ...tests.slice(0, 200).map((t) => "- " + t), "");
    lines.push("## Files by folder");
    for (const [g, ls] of groups) lines.push("", "### " + g, "", ...ls);
    mkdirSync(join(root, ".kuron"), { recursive: true });
    writeFileSync(join(root, ".kuron", "map.md"), lines.join("\n") + "\n");
    return { files: files.length, folders: groups.size, tests: tests.length };
  }
  // lang: the page's language, for the person's opening line (a message bubble the page does not translate)
  function startReverse(lang = "ja") {
    if (!ws) throw Error("先にフォルダを開いてください");
    if (isSharedDir(ws.path)) throw Error("共有された舞台のフォルダでは使えません");
    const m = buildMap(ws.path);
    if (!m.files) throw Error("このフォルダには、舞台にするコードが見つかりません");
    newConversation();
    conv.reverse = { at: new Date().toISOString(), ...m };
    conv.title = "コードから: " + ws.name;
    conv.messages.push({ role: "user", text: lang === "en" ? "Make a stage of how this folder's code behaves now (reverse)" : "このフォルダのコードから、今の動きを舞台にして（逆変換）", at: new Date().toISOString() });
    saveConv();
    send({ type: "conversation" });
    chatTurn(conv, REVERSE_PROMPT + `\n\n[kuron] map: .kuron/map.md (${m.files} source files in ${m.folders} folders, ${m.tests} test files)`);
    return { ok: true, ...m };
  }
  // The stage's checks played on a copy of the world, one press at a time by the event model, and each expectation
  // judged against the world before and after (as kuron dev does): how many scenarios hold on the stage.
  let checking = null;
  async function stageChecks() {
    if (!world || !conv) throw Error("先にフォルダを開いてください");
    if (checking) throw Error("筋書きを演じている途中です");
    const list = world.data.checks || [];
    if (!list.length) throw Error("この舞台には確かめの筋書きがありません");
    const c = conv, base = world, place = ws, results = [];
    checking = { done: 0, total: list.length };
    send({ type: "stagecheck", phase: "start", total: list.length });
    try {
      for (const ch of list) {
        const w = base.copy(), before = w.view(), r = { name: ch.name, steps: [], expect: [], ok: true }, trail = [];
        let prev = before;
        try {
          for (const st of ch.steps || []) {
            const id = randomUUID();
            turns.set(id, { role: "event", world: w, images: [], sound: null, calls: [], emit: () => {} });
            try {
              const res = await runTurn({ role: "event", model: settings.eventModel, world: w, hostUrl, turnId: id, message: `EVENT: ${st.intent}${st.inputs ? `\nINPUTS: ${JSON.stringify(st.inputs)}` : ""}${st.item ? `\nITEM (find it yourself): ${st.item}` : ""}` });
              r.steps.push({ intent: st.intent, text: String(res.text || "").slice(0, 300) });
            } finally {
              turns.delete(id);
            }
            const now = w.view();
            trail.push(step(st.intent, st.inputs, prev, now));
            prev = now;
          }
          for (const e of ch.expect || []) {
            const { value } = await chat({ model: settings.eventModel, system: JUDGE_PROMPT(langName(w.data.lang || "en")), user: judgeInput({ scenario: ch.name, expectation: e, screens: w.data.screens, before, steps: trail, after: w.view() }), schema: JUDGE_SCHEMA });
            r.expect.push({ text: e, pass: !!value?.pass, reason: String(value?.reason || "").slice(0, 400) });
            if (!value?.pass) r.ok = false;
          }
        } catch (err) {
          r.ok = false;
          r.error = String(err.message || err).slice(0, 300);
        }
        results.push(r);
        checking = { done: results.length, total: list.length };
        send({ type: "stagecheck", phase: "progress", ...checking, name: ch.name, ok: r.ok });
      }
    } finally {
      checking = null;
    }
    c.checksRun = { at: new Date().toISOString(), passed: results.filter((x) => x.ok).length, total: results.length, results };
    save(join(HOME(), "ws", place.id, "conversations", c.id + ".json"), { ...c, updated: new Date().toISOString() });
    send({ type: "stagecheck", phase: "done", passed: c.checksRun.passed, total: c.checksRun.total });
    return c.checksRun;
  }

  // Both sides notice: every step of a job reaches the screen, and a job that needs the cloud model reaches it.
  D.subscribe((e) => {
    if (!ws || e.repo !== ws.path) return;
    send({ type: "job", event: e });
    if (e.phase === "needs-cloud" && settings.autoEscalate) {
      const owner = jobOwner.get(e.id) || conv?.id;
      const c = owner === conv?.id ? conv : json(convFile(owner), null);
      if (!c) return;
      const j = D.readJob(e.id);
      kuronSays(c, `実装の単位「${j.goal}」(job ${e.id}) があなたの判断を待っています。${j.gap?.reason || ""}${j.gap?.lastError ? "（最後のエラー: " + j.gap.lastError + "）" : ""} 必要なら delegate_update で仕様を直してください。このあとに出した実装の単位は、これが通るか delegate_stop で止めるまで待ちます。`);
    }
  });

  /* ---------- edit mode: the person changes the stage by hand ---------- */
  // An edit is applied only while the stage is still what the person's screen showed (base), through the hand the
  // designer uses (write_page, define_screen), so it passes the same checks. Kuron decides nothing about what an edit
  // means: each one is kept with the person's note and told to the designer in one notice (when edit mode closes, or
  // with the person's next message), and the designer brings the brief in line or asks the person (ask_person).
  // the notes not yet told to the designer are kept in the conversation (conv.handEdits), so a restart keeps them;
  // they are told only when the person presses to send them (or with a message of theirs), never by themselves
  const FRAMES = HANDS.find((h) => h.name === "define_screen").input.properties.frame.enum;
  function handEdit(b) {
    if (!world || !conv) throw Error("先にフォルダを開いてください");
    const d = world.data,
      hand = (n) => HANDS.find((h) => h.name === n);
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
      try {
        parts = JSON.parse(b.next);
      } catch {
        throw Error("部品の並びが読めません");
      }
      r = hand("define_screen").run({ world }, { name: s.name, device: s.device, frame: s.frame, parts });
      where = "screen " + b.name;
    } else if (b.kind === "device") {
      const list = d.screens.filter((x) => x.device === b.device);
      if (!list.length) throw Error("端末が見つかりません: " + b.device);
      if (!FRAMES.includes(b.frame)) throw Error("その形の端末はありません: " + b.frame);
      // the person's choice holds: define_screen keeps it and refuses another form until the person is asked
      // a model's real screen size (CSS pixels), as browsers' device lists give it: the face draws the screen that size
      const vw = Math.round(+b.viewport?.w), vh = Math.round(+b.viewport?.h), viewport = vw >= 120 && vw <= 4000 && vh >= 120 && vh <= 4000 ? { w: vw, h: vh } : null;
      for (const s of list) {
        s.frame = b.frame;
        if (b.platform) s.platform = String(b.platform).slice(0, 60);
        else delete s.platform;
        if (viewport) s.viewport = viewport;
        else delete s.viewport;
        s.chosen = { frame: b.frame, platform: s.platform || "", ...(viewport ? { viewport } : {}) };
      }
      world.changed("screens");
      r = text("device set");
      where = "device " + b.device;
    } else throw Error("直しの種類がありません");
    if (r.isError) throw Error(r.content.map((x) => x.text).join(" ").slice(0, 400));
    const note = String(b.note || "").slice(0, 600), list = (conv.handEdits ||= []);
    // taking back an edit that was not told yet leaves nothing to tell: the two cancel out
    const back = b.undoOf ? list.lastIndexOf(`[${where}] ${String(b.undoOf).slice(0, 600)}`) : -1;
    if (back >= 0) list.splice(back, 1);
    else list.push(`[${where}] ${note}`);
    saveConv();
    try {
      const dir = join(wsDir(), "edits");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, conv.id + ".jsonl"), JSON.stringify({ at: new Date().toISOString(), kind: b.kind, name: b.name ?? b.device, note, base: b.base ?? null, next: b.kind === "device" ? { frame: b.frame, platform: b.platform || "" } : b.next }) + "\n", { flag: "a" });
    } catch {}
    return { ok: true, waiting: list.length };
  }
  const editNotice = (list) =>
    `The person changed the stage by hand in edit mode (${list.length} change${list.length > 1 ? "s" : ""}, in order):\n${list.map((x, i) => `${i + 1}. ${x}`).join("\n")}\n` +
    "These are the person's own decisions: keep them, and do not undo or redo them. The pages' text changed, so read a page again (overview) before you change it with edit_page. Bring the brief, the intents and the data in line with them. If a change alters what the system does or who uses it (a button or field added, removed or renamed, what a press does, a device or platform), ask the person with mcp__kuron__ask_person (one question, 2 to 4 short answers) before you change the brief; otherwise reply with one short sentence.";
  // the person's press: the edits go to the designer in one turn, with the person's words when they wrote some
  function tellEdits(b = {}) {
    const list = conv?.handEdits || [];
    if (!list.length) return { told: 0 };
    const words = String(b.text || "").trim();
    if (words) {
      userSays(words);
      return { told: list.length };
    }
    if (chats.has(conv.id)) throw Error("前の返答を待っています");
    conv.handEdits = [];
    saveConv();
    kuronSays(conv, editNotice(list));
    return { told: list.length };
  }

  /* ---------- presses and timers: the event model plays the system, one at a time ---------- */
  // the fast mode (Settings, off by default): a press the playbook knows is judged by the local decision model (fast.js)
  const fast = createFast({ settings, dir: () => join(wsDir(), "playbooks"), emit: send, log });
  const idleMs = +process.env.KURON_TIMER_IDLE_MS || 600000;
  let lastUse = Date.now(), playing = Promise.resolve();
  const due = new Map(), waiting = new Set();
  function pressEvent(ev) {
    if (!ev.source) lastUse = Date.now();
    const w = world;
    const run = playing.then(() => { if (w !== world) throw Error("会話が切り替わりました"); return playEvent(ev); });
    playing = run.catch(() => {});
    return run;
  }
  async function playEvent(ev) {
    const id = randomUUID();
    // a picture that came with the press (a camera part, a stage's tell, a file the person chose) reaches the model
    // through look, as in kuron dev; until 2026-12-08 the app dropped it here
    const images = (Array.isArray(ev.images) ? ev.images : []).filter((x) => typeof x === "string" && /^data:image\//.test(x)).slice(0, 4);
    turns.set(id, { role: "event", world, images, sound: null, calls: [], emit: send });
    const msg = `EVENT: ${ev.intent}${ev.screen ? `\nON SCREEN: ${ev.screen}` : ""}${ev.item ? `\nITEM: ${JSON.stringify(ev.item)}` : ""}${ev.inputs && Object.keys(ev.inputs).length ? `\nINPUTS: ${JSON.stringify(ev.inputs)}` : ""}${images.length ? "\nA picture came with it (use look)." : ""}${ev.source ? `\nFROM: ${ev.source}` : ""}`;
    // Every press played is kept with the state before and after it, one line per press in the conversation's record,
    // as kuron dev keeps build-examples: the fast mode learns from these lines and checks against them.
    const w = world, c = conv, place = ws, t0 = Date.now(), before = w.view();
    const beforeData = settings.fastMode ? JSON.parse(JSON.stringify({ values: w.data.values || {}, collections: w.data.collections || {} })) : null;
    let reply = null, error = null, how = settings.eventModel, quick = null;
    try {
      quick = images.length ? null : await fast.play(ev, w, c).catch(() => null);
      if (quick) { how = quick.model; reply = { text: quick.text, ms: Date.now() - t0, turns: 0, fast: quick }; return reply; }
      reply = await runTurn({ role: "event", model: settings.eventModel, world, hostUrl, turnId: id, message: msg });
      // what the playing model did becomes a move the decision model can choose next time (the AI's own data)
      try { const learned = fast.learn(ev, beforeData, w, reply?.text || ""); if (learned) reply.learned = learned.name; } catch (e) { log("learn: " + e.message); }
      // with the fast mode on, the page is told why this press went to the playing model
      if (settings.fastMode && fast.tried) reply.fastTried = fast.tried;
      return reply;
    } catch (e) { error = String(e.message || e).slice(0, 300); throw e; } finally {
      turns.delete(id);
      try {
        const strip = ({ __sounds, __bands, ...rest }) => rest;
        const dir = join(HOME(), "ws", place.id, "presses");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, c.id + ".jsonl"), JSON.stringify({ at: new Date(t0).toISOString(), intent: ev.intent, screen: ev.screen ?? null, item: ev.item ?? null, inputs: ev.inputs ?? {}, source: ev.source ?? null, model: how, ...(quick ? { fast: { way: quick.way, confidence: quick.confidence } } : fast.tried ? { fastTried: fast.tried } : {}), ms: Date.now() - t0, turns: reply?.turns ?? null, text: reply?.text ?? null, error, before: strip(before), after: strip(w.view()) }) + "\n", { flag: "a" });
      } catch {}
    }
  }
  const used = () => Math.max(lastUse, Date.parse(conv?.messages?.findLast((m) => m.role === "user")?.at || "") || 0);
  let listened = false;
  const ticker = setInterval(() => {
    try { if (server.listening) listened = true; else { if (listened) clearInterval(ticker); return; } } catch { return; }
    if (!world || !conv || Date.now() - used() > idleMs) return;
    for (const t of (world.data.timers || [])) {
      const key = conv.id + "|" + t.name, now = Date.now(), every = Math.max(5, +t.every || 0) * 1000;
      if (!due.has(key)) { due.set(key, now + every); continue; }
      if (now >= due.get(key) && !waiting.has(key)) {
        due.set(key, now + every);
        waiting.add(key);
        pressEvent({ intent: t.intent, source: "timer " + t.name }).catch(() => {}).finally(() => waiting.delete(key));
      }
    }
  }, 1000);
  ticker.unref?.();

  /* ---------- what the screen reads ---------- */
  async function state() {
    const inFolder = ws ? D.jobs(200).filter((j) => j.repo === ws.path) : [];
    const mine = jobsOfConv(inFolder);
    const jobs = (settings.jobsAll ? inFolder.slice(0, 80) : mine).map((j) => ({ ...j, ...D.status(j.id), mine: jobOwner.get(j.id) === conv?.id }));
    return {
      settings: { ...settings },
      jobsOther: inFolder.length - mine.length,
      folder: ws ? { path: ws.path, name: ws.name } : null,
      conversations: listConvs(),
      conversation: conv ? { id: conv.id, title: conv.title, messages: conv.messages, usage: conv.usage, busy: chats.has(conv.id), handEdits: conv.handEdits || [], shared: conv.shared || null, origin: conv.origin || null, reverse: conv.reverse || null, checksRun: conv.checksRun || null, checking } : null,
      world: world ? { data: world.data, view: world.view() } : null,
      scene: world ? await resolvedScene() : null,
      jobs,
      checks: ws ? D.readChecks(ws.path) : {},
      vision: vision ? vision.stats() : null,
      modes: MODES,
      stale: stale(),
    };
  }
  // How kuron reaches its models, for the person to see at a glance: Claude through Claude Code on their subscription,
  // models on this Mac through Ollama, and the fast mode's d1-3B. Nothing is called that costs anything, and the
  // account itself is not read (only whether Claude Code has a login).
  async function connections() {
    const out = { claude: { found: false, version: "", signedIn: false }, ollama: { running: false, models: [] }, d1: { ready: false } };
    try {
      const v = execFileSync(process.env.KURON_CLAUDE || "claude", ["--version"], { timeout: 8000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      out.claude.found = true;
      out.claude.version = v.trim().split("\n")[0].slice(0, 60);
    } catch {}
    const cfg = json(join(homedir(), ".claude.json"), null);
    out.claude.signedIn = !!(cfg && (cfg.oauthAccount || cfg.primaryApiKey));
    try {
      const r = await fetch(new URL("/api/tags", HOST), { signal: AbortSignal.timeout(2500) });
      out.ollama.models = ((await r.json()).models || []).map((m) => m.name);
      out.ollama.running = true;
    } catch {}
    out.d1.ready = existsSync(settings.fastPython || FAST_DEFAULTS.fastPython) && existsSync(settings.fastModel || FAST_DEFAULTS.fastModel);
    // how a model with no search of its own searches: Ollama's web search when its key is set, else Claude's
    out.web = { way: searchWay(), ollamaKey: !!process.env.OLLAMA_API_KEY };
    out.roles = { designer: settings.cloudModel, designerLocal: !isClaudeModel(settings.cloudModel), implementer: settings.localModel, implementerLocal: !isClaudeModel(settings.localModel) };
    return out;
  }
  // Home: every idea kuron has shaped, across the folders it worked in. One entry per conversation: its stage, and whether
  // the person went on to implement it (and how far the folder's jobs got). Folders that are gone are left out.
  function home() {
    const root = join(HOME(), "ws"), out = [];
    if (!existsSync(root)) return { ideas: out };
    const all = D.jobs(1000);
    for (const id of readdirSync(root)) {
      const w = json(join(root, id, "workspace.json"), null);
      if (!w?.path || !existsSync(w.path)) continue;
      const jobs = all.filter((j) => j.repo === w.path);
      const passed = jobs.filter((j) => j.state === "passed").length, open = jobs.filter((j) => !["passed", "undone", "stopped", "failed"].includes(j.state)).length;
      const dir = join(root, id, "conversations");
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
        const c = json(join(dir, f), null);
        if (!c?.id) continue;
        const wd = json(join(root, id, "worlds", c.id + ".json"), null), screens = wd?.screens || [];
        const asked = (c.messages || []).filter((m) => m.role === "user");
        if (!asked.length && !screens.length) continue;
        const implemented = asked.some((m) => /^IMPLEMENT\b/.test(m.text || ""));
        out.push({
          folder: w.path, folderName: basename(w.path), id: c.id, title: c.title || "会話",
          updated: c.updated || c.created || w.opened, turns: c.usage?.turns || 0, cost: c.usage?.cost || 0,
          stage: { name: wd?.name || "", brief: String(wd?.brief || "").replace(/\s+/g, " ").slice(0, 140), devices: new Set(screens.map((x) => x.device)).size },
          state: c.shared ? "shared" : implemented ? (open ? "building" : passed ? "built" : "asked") : "stage",
          ...(c.shared ? { by: c.shared.by || "", owner: c.shared.owner || c.shared.by || "" } : c.origin ? { from: c.origin.name || "", owner: c.origin.owner || c.origin.by || "" } : {}),
          current: ws?.path === w.path && conv?.id === c.id,
        });
      }
    }
    out.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")));
    return { ideas: out };
  }
  function job(id) {
    const j = D.readJob(id);
    return { status: D.status(id), events: D.events(id).slice(-40), revisions: [...(j.revisions || []), { revision: j.revision, goal: j.goal, spec: j.spec, note: j.note ?? null }], files: j.files.map((f) => f.path), history: j.history || [] };
  }
  async function localModels() {
    try {
      const r = await fetch(new URL("/api/tags", HOST), { signal: AbortSignal.timeout(3000) });
      return (await r.json()).models.map((m) => m.name);
    } catch {
      return [];
    }
  }

  /* ---------- http ---------- */
  const body = (req) =>
    new Promise((ok) => {
      let s = "";
      req.on("data", (d) => (s += d));
      req.on("end", () => {
        try {
          ok(s ? JSON.parse(s) : {});
        } catch {
          ok({});
        }
      });
    });
  const out = (res, code, v) => {
    res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(v));
  };
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, "http://localhost");
      // Only this machine, only this window: a page from elsewhere cannot reach the app through the browser.
      const host = String(req.headers.host || "");
      if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return out(res, 403, { error: "host" });
      if (req.method === "GET" && (u.pathname === "/" || u.pathname === "/index.html")) {
        res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store", "content-security-policy": CSP });
        return res.end(readFileSync(join(ROOT, "app", "index.html")));
      }
      if (req.method === "GET" && (u.pathname.startsWith("/app/") || u.pathname === "/web/face.js" || u.pathname === "/web/face.css" || u.pathname === "/web/edit.js" || u.pathname === "/web/edit-scan.js" || u.pathname === "/web/devices.js" || u.pathname === "/ui/parts.js" || u.pathname === "/ui/scene3d.js")) {
        const f = join(ROOT, u.pathname.slice(1));
        if (!f.startsWith(ROOT) || !existsSync(f)) return out(res, 404, { error: "not found" });
        res.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream", "cache-control": "no-store" });
        return res.end(readFileSync(f));
      }
      // The hands of a running turn: its id is the key, and it stops working when the turn ends.
      if (u.pathname === "/api/hand" && req.method === "POST") {
        const b = await body(req),
          t = turns.get(b.turn),
          h = HANDS.find((x) => x.name === b.name);
        if (!t) return out(res, 200, fail("this turn has ended"));
        if (!h || !(h.roles.includes(t.role) || (t.web && h.roles.includes("web")))) return out(res, 200, fail(`hand "${b.name}" is not available here`));
        const problems = shapeProblems(h.input, b.args || {});
        if (problems.length) return out(res, 200, fail("not done, fix and call again: " + problems.slice(0, 12).join("; ")));
        try {
          const r = await h.run({ world: t.world, turn: t, emit: t.emit, app: t.role === "chat" || t.role === "shared" ? { ...app, delegateStart: (a) => app.delegateStart(a, t), askPerson: (a) => app.askPerson(a, t) } : null }, b.args || {});
          t.calls.push({ name: b.name });
          return out(res, 200, r);
        } catch (e) {
          return out(res, 200, fail(e.message));
        }
      }
      const given = req.headers["x-kuron-token"] || u.searchParams.get("token");
      if (given !== token) return out(res, 401, { error: "token" });
      if (u.pathname === "/api/app/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
        res.write('data: {"type":"hello"}\n\n');
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }
      const P = u.pathname,
        b = req.method === "POST" ? await body(req) : {};
      if (P === "/api/app/state") return out(res, 200, await state());
      if (P === "/api/app/models") return out(res, 200, { local: await localModels() });
      if (P === "/api/app/home") return out(res, 200, home());
      if (P === "/api/app/connections") return out(res, 200, await connections());
      if (P === "/api/app/settings" && req.method === "POST") {
        for (const k of ["cloudModel", "cloudEffort", "eventModel", "localModel", "visionModel"]) if (typeof b[k] === "string" && b[k].trim()) settings[k] = b[k].trim();
        if (typeof b.skeletonModel === "string") settings.skeletonModel = b.skeletonModel.trim();
        // parts_extend needs a model on this Mac: the last one chosen as implementer is kept for it
        if (!isClaudeModel(settings.localModel)) settings.extendModel = settings.localModel;
        if (typeof b.autoEscalate === "boolean") settings.autoEscalate = b.autoEscalate;
        for (const k of ["webDesigner", "webImplementer", "jobsAll"]) if (typeof b[k] === "boolean") settings[k] = b[k];
        if (typeof b.fastMode === "boolean") {
          const on = b.fastMode && !settings.fastMode;
          settings.fastMode = b.fastMode;
          // turned on: wake the decision model and have the playbook written now, not at the first press
          if (on) { fast.start().catch(() => {}); if (world && conv) fast.playbook(world, conv); }
        }
        if (Number.isFinite(b.fastThreshold) && b.fastThreshold >= 0.5 && b.fastThreshold < 1) settings.fastThreshold = b.fastThreshold;
        saveSettings();
        return out(res, 200, { settings });
      }
      // reverse mode: the open folder's code as a stage; the stage's checks played and counted
      if (P === "/api/app/reverse/start" && req.method === "POST") return out(res, 200, startReverse(b.lang === "en" ? "en" : "ja"));
      if (P === "/api/app/stage/checks" && req.method === "POST") {
        if (checking) throw Error("筋書きを演じている途中です");
        if (!(world?.data.checks || []).length) throw Error("この舞台には確かめの筋書きがありません");
        stageChecks().catch((e) => send({ type: "stagecheck", phase: "error", error: e.message }));
        return out(res, 200, { started: true });
      }
      // sharing stages (kuron 形式): write one to share, open one apart, take one in as the person's own
      if (P === "/api/app/share/summary") {
        const { data, c } = stored(u.searchParams.get("folder"), u.searchParams.get("id"));
        const from = c?.origin || c?.shared || null;
        return out(res, 200, data ? { ...stageSummary(data), owner: from ? from.owner || ownerOf(from) : "", credits: from?.credits || [], from: from?.name || "" } : null);
      }
      if (P === "/api/app/share/export" && req.method === "POST") return out(res, 200, shareExport(b));
      if (P === "/api/app/spec/export" && req.method === "POST") return out(res, 200, specExport());
      if (P === "/api/app/share/open" && req.method === "POST") return out(res, 200, await shareOpen(b));
      if (P === "/api/app/share/adopt" && req.method === "POST") return out(res, 200, shareAdopt(b));
      if (P === "/api/app/folder" && req.method === "POST") {
        openFolder(b.path);
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/conversations/new" && req.method === "POST") {
        newConversation();
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/conversations/open" && req.method === "POST") {
        openConversation(b.id);
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/conversations/rename" && req.method === "POST") {
        if (conv && b.id === conv.id && typeof b.title === "string") {
          conv.title = b.title.slice(0, 80);
          saveConv();
        }
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/conversations/delete" && req.method === "POST") {
        const id = String(b.id || "").replace(/[^a-z0-9]/g, "");
        if (chats.has(id)) return out(res, 409, { error: "返答の途中です" });
        rmSync(convFile(id), { force: true });
        rmSync(join(wsDir(), "worlds", id + ".json"), { force: true });
        if (conv?.id === id) {
          const next = listConvs()[0];
          if (next) openConversation(next.id);
          else newConversation();
        }
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/send" && req.method === "POST") {
        userSays(b.text, { implement: !!b.implement, images: b.images });
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/stop" && req.method === "POST") {
        chats.get(conv?.id)?.kill("SIGTERM");
        return out(res, 200, { ok: true });
      }
      if (P === "/api/app/event" && req.method === "POST") return out(res, 200, await pressEvent(b));
      if (P === "/api/app/edit" && req.method === "POST") return out(res, 200, handEdit(b));
      if (P === "/api/app/edit/tell" && req.method === "POST") return out(res, 200, tellEdits(b));
      if (P === "/api/app/scene-status" && req.method === "POST") return out(res, 200, sceneReport(b));
      if (P === "/api/app/attachment" && req.method === "GET") {
        const f = String(u.searchParams.get("f") || "");
        if (!ws || !/^\.kuron\/attachments\/[a-z0-9-]+\.(png|jpg|webp|gif)$/.test(f) || !existsSync(join(ws.path, f))) return out(res, 404, { error: "not found" });
        res.writeHead(200, { "content-type": "image/" + (f.endsWith(".jpg") ? "jpeg" : f.split(".").pop()), "cache-control": "no-store" });
        return res.end(readFileSync(join(ws.path, f)));
      }
      if (P === "/api/app/parts/search") return out(res, 200, { text: (await parts()).tools.searchText(String(u.searchParams.get("q") || "").slice(0, 200), { limit: 8 }) });
      if (P === "/api/app/scene/option" && req.method === "POST") return out(res, 200, { ref: await changeOption(b) });
      if (P === "/api/app/parts/axes") return out(res, 200, await axesOf(u.searchParams.get("ref")));
      if (P === "/api/app/job") return out(res, 200, job(u.searchParams.get("id")));
      if (P === "/api/app/job/diff") return out(res, 200, { diff: D.diff(u.searchParams.get("id")) });
      if (P === "/api/app/job/stop" && req.method === "POST") return out(res, 200, D.stop(b.id));
      if (P === "/api/app/job/undo" && req.method === "POST") return out(res, 200, D.undo(b.id));
      // Checks are commands; only the person adds them, from this window.
      if (P === "/api/app/checks" && req.method === "POST") {
        if (!ws) throw Error("先にフォルダを開いてください");
        D.allowCheck(ws.path, String(b.name || ""), String(b.run || ""), +b.timeout || 300);
        return out(res, 200, { checks: D.readChecks(ws.path) });
      }
      if (P === "/api/app/vision/start" && req.method === "POST") {
        if (!vision) throw Error("先にフォルダを開いてください");
        return out(res, 200, vision.start({ source: b.source, windowId: b.windowId, label: b.label, fps: b.fps, mode: b.mode }));
      }
      if (P === "/api/app/vision/stop" && req.method === "POST") return out(res, 200, vision?.stop() ?? null);
      if (P === "/api/app/vision/mode" && req.method === "POST") return out(res, 200, vision?.setMode(b.mode) ?? null);
      if (P === "/api/app/vision/frame") {
        const f = vision?.framePath(u.searchParams.get("name"));
        if (!f) return out(res, 404, { error: "no frame" });
        res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-store" });
        return res.end(readFileSync(f));
      }
      return out(res, 404, { error: "unknown" });
    } catch (e) {
      return out(res, 400, { error: String(e.message || e) });
    }
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  hostUrl = "http://127.0.0.1:" + server.address().port;
  D.recover();
  setTimeout(() => parts().then((P) => P.tools.searchText("warm up", { limit: 1 })).catch(() => {}), 100);
  if (folder) {
    try {
      openFolder(folder);
    } catch (e) {
      log("could not open " + folder + ": " + e.message);
    }
  } else if (settings.recent[0] && existsSync(settings.recent[0])) {
    try {
      openFolder(settings.recent[0]);
    } catch {}
  }
  const url = hostUrl + "/?token=" + token;
  return { url, token, port: server.address().port, server, close: () => (vision?.stop(), fast.close(), server.close()) };
}
