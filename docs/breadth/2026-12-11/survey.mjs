// How wide is kuron? (2026-12-11, from 2026-12-08-coverage/survey.mjs) One request per field (large design, exact systems, cooking, crafts, games and more). Each idea goes to kuron for Mac's own host as the person would type it,
// with real models (designer Opus 5.5 effort medium, Claude Haiku 5.5 for presses). When the designer's turn ends, the
// page is photographed and the stage summarised; a separate reader (Claude Sonnet 5.5, a fresh Claude Code turn that
// reads the picture) says for each point of the idea whether the stage plays it, and if not, whether a capability is
// missing (no hand can do it) or the model made a mistake. The designer's own reports (report_missing) are kept too.
// The person's own app and records are not touched: every idea runs on folders under /Users/Shared/kuron-cover.
//   node survey.mjs [--only id,id] [--tag t]
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { chrome } from "./rec-chrome.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const K = process.env.KURON_REPO || join(HERE, "../../..");
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = arg("--only") ? arg("--only").split(",") : null;
const TAG = arg("--tag", "");
const RUNS = join(HERE, "runs" + TAG);
mkdirSync(RUNS, { recursive: true });
const ideas = JSON.parse(readFileSync(join(HERE, "ideas.json"), "utf8")).filter((x) => !ONLY || ONLY.includes(x.id));
const log = (...a) => { const l = new Date().toTimeString().slice(0, 8) + " " + a.join(" "); console.log(l); appendFileSync(join(HERE, "log" + TAG + ".txt"), l + "\n"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CLAUDE = spawnSync("which", ["claude"], { encoding: "utf8" }).stdout.trim();
const METER = process.env.KURON_METER || ""; // optional: a wrapper around claude that logs each call (cost, time) to KURON_METER_LOG

const READER = `You check whether a prototype stage plays an idea. You get the idea, its points, a summary of what the stage holds (screens, pages, data, rules, timers), the designer's reply, the capabilities the designer reported missing, and a screenshot of the stage (Read it). For each point decide: shown "yes" (the stage really does it, by hand, now), "partly" (it is there but faked, static, or only described), or "no". When it is not "yes", give the cause: "missing-capability" when no hand of the stage could do it (for example: real images from photos, live camera tracking, sound analysis, device motion, real location, files in or out, real notifications, live external data, hardware), or "model" when the hands could have done it and the designer did not. Name the capability in general words, not this idea's words. A page element with data-live-style, data-live-text or data-live-when is bound to live values the device senses many times a second (pointer, tilt, motion.steps, face.x/y from the camera, mic.level/pitch/note/claps, place.lat/lon) and runs on the device without a model: count a point as shown when such a binding really does what the point asks, even though a screenshot cannot show it moving. Reply with only a JSON object: {"points":[{"point":"...","shown":"yes|partly|no","cause":"missing-capability|model|","capability":"...","evidence":"one short sentence"}],"summary":"one sentence"}`;

function summary(s) {
  const w = s.world ?? {};
  const d = w.data ?? {};
  // the pages' own markup (trimmed), so the reader sees what they bind: live bindings run on the device every frame
  const pages = Object.entries(d.values ?? {}).filter(([, v]) => typeof v === "string" && /<\w/.test(v)).map(([k, v]) => k + ": " + v.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/\s+/g, " ").slice(0, 2500));
  return JSON.stringify({
    brief: (w.brief ?? s.brief ?? "").toString().slice(0, 1500),
    screens: (w.screens ?? []).map((x) => ({ name: x.name ?? x.id, device: x.device, parts: (x.parts ?? []).map((p) => p.kind + (p.label ? ":" + p.label : "") + (p.name ? "=" + p.name : "")).slice(0, 25) })),
    pages,
    collections: Object.fromEntries(Object.entries(d.collections ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.length + " rows" : typeof v])),
    values: Object.keys(d.values ?? {}).slice(0, 40),
    timers: w.timers ?? null,
    scene: w.scene ? Object.keys(w.scene) : null,
  }).slice(0, 20000);
}
function read(idea, dir, sum, reply, missing) {
  const prompt = `Idea: ${idea.idea}\n\nPoints:\n${idea.points.map((p, i) => i + 1 + ". " + p).join("\n")}\n\nStage summary: ${sum}\n\nDesigner's reply: ${String(reply).slice(0, 2000)}\n\nCapabilities the designer reported missing: ${JSON.stringify(missing)}\n\nScreenshot: ${join(dir, "stage.png")}`;
  const r = spawnSync(CLAUDE, ["-p", prompt, "--model", "claude-sonnet-5-5", "--effort", "medium", "--setting-sources", "project", "--strict-mcp-config", "--tools", "Read", "--allowedTools", "Read", "--append-system-prompt", READER, "--output-format", "json"], { cwd: dir, encoding: "utf8", timeout: 600000, maxBuffer: 1 << 26 });
  let out = {};
  try { out = JSON.parse(r.stdout); } catch {}
  const text = String(out.result ?? "");
  let verdict = null;
  try { verdict = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch {}
  return { verdict, cost: out.total_cost_usd ?? 0, raw: verdict ? null : text.slice(0, 600) + String(r.stderr || "").slice(0, 300) };
}

const c = await chrome({ width: 1600, height: 2200, gpu: true });
for (const idea of ideas) {
  const dir = join(RUNS, idea.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ROOT = "/Users/Shared/kuron-breadth/" + idea.id;
  rmSync(ROOT, { recursive: true, force: true });
  const APP = join(ROOT, "app"), FOLDER = join(ROOT, "work");
  for (const d of [APP, FOLDER]) mkdirSync(d, { recursive: true });
  writeFileSync(join(APP, "settings.json"), JSON.stringify({ cloudModel: "opus", cloudEffort: "medium", eventModel: "claude-haiku-5-5", skeletonModel: arg("--skeleton", "") }));
  Object.assign(process.env, { KURON_APP_DIR: APP, KURON_DELEGATE_DIR: join(ROOT, "jobs"), ...(METER ? { KURON_CLAUDE: METER } : {}), KURON_METER_LOG: join(dir, "calls.jsonl") });
  const started = Date.now();
  let row = { id: idea.id, area: idea.area };
  let host = null;
  try {
    const { serveApp } = await import(join(K, "lib/app/server.js"));
    host = await serveApp({ port: 0, folder: FOLDER });
    const base = "http://127.0.0.1:" + host.port;
    const api = async (path, body) => {
      const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": host.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      return r.json().catch(() => ({}));
    };
    await sleep(8000); // the host reads the parts catalog first
    await api("/api/app/send", { text: idea.idea });
    let s, firstShape = null, skeletonSeen = null;
    for (;;) {
      await sleep(1000);
      s = await api("/api/app/state");
      const d = s.world?.data || {};
      if (!firstShape && ((d.screens || []).length || Object.values(d.values || {}).some((v) => typeof v === "string" && /<\w/.test(v)))) {
        firstShape = { seconds: Math.round((Date.now() - started) / 100) / 10, skeleton: !!d.skeleton, screens: (d.screens || []).map((x) => x.name) };
        if (d.skeleton) await c.open(base + "/?token=" + host.token, 2500).then(() => c.png(join(dir, "skeleton.png"))).catch(() => {});
      }
      if (d.skeleton && !skeletonSeen) skeletonSeen = d.skeleton;
      const n = (s.conversation?.messages ?? []).filter((m) => m.role === "assistant").length;
      if (!s.conversation?.busy && n > 0) break;
      if (Date.now() - started > 20 * 60000) throw Error("the designer did not finish in 20 minutes");
    }
    const reply = (s.conversation.messages ?? []).filter((m) => m.role === "assistant").map((m) => m.text ?? m.content ?? "").join("\n").slice(-3000);
    writeFileSync(join(dir, "state.json"), JSON.stringify(s, null, 1));
    await c.open(base + "/?token=" + host.token, 4000);
    await c.png(join(dir, "stage.png"));
    const missingFile = join(APP, "missing.jsonl");
    const missing = existsSync(missingFile) ? readFileSync(missingFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    const designerSeconds = Math.round((Date.now() - started) / 1000);
    const calls = existsSync(join(dir, "calls.jsonl")) ? readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
    // where things came from (lib/provenance.js), with the idea as what the person said
    const { check } = await import(join(K, "lib/provenance.js"));
    const prov = check(s.world?.data || {}, idea.idea, () => false);
    const sum = summary(s);
    const r = read(idea, dir, sum, reply, missing.map(({ what, why, standIn }) => ({ what, why, standIn })));
    row = { ...row, firstShape, skeletonSeen, finalScreens: (s.world?.data?.screens || []).map((x) => x.name), designerSeconds, designerCalls: calls.length, calls, missing, provenance: prov.count, provenanceRows: prov.rows.filter((x) => x.state !== "said" && x.state !== "added").slice(0, 40), checkedByDesigner: !!(s.world?.data?.provenance), verdict: r.verdict, readerCost: r.cost, readerRaw: r.raw, reply: reply.slice(0, 800) };
    const pts = r.verdict?.points ?? [];
    log(idea.id, `${pts.filter((p) => p.shown === "yes").length}/${idea.points.length} yes, ${pts.filter((p) => p.shown === "partly").length} partly; missing reported ${missing.length}; sources ${JSON.stringify(prov.count)}; designer checked ${!!s.world?.data?.provenance}; first shape ${firstShape ? firstShape.seconds + " s" + (firstShape.skeleton ? " (skeleton " + (skeletonSeen?.model || "") + ")" : " (designer)") : "none"}; ${designerSeconds} s`);
  } catch (e) {
    row = { ...row, error: String(e.stack || e).slice(0, 600) };
    log(idea.id, "error", String(e.message || e).slice(0, 200));
  } finally {
    try { host?.close?.(); } catch {}
  }
  appendFileSync(join(HERE, "results" + TAG + ".jsonl"), JSON.stringify(row) + "\n");
}
await c.close?.();
log("done");
process.exit(0);
