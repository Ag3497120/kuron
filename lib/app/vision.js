// Seeing, for the conversation. Frames of a window or of the screen are taken on this Mac, and only what the
// routing allows ever reaches the cloud model: unchanged frames never leave, a describing model (on this Mac, unless the
// person chose another) can turn the changed ones into a sentence, and the cloud model looks at a picture only when it
// asks for one.
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { HOST, chat } from "../llm.js";
import { isOllamaCloud, placeOf, usable } from "../model-name.js";

export const MODES = ["all", "changes", "local-text", "local-only"];
const CAPTION_TOKENS = 60, CAPTION_MS = 120000;

// Claude's visual tokens: one per 28×28 patch. An image over the high-resolution tier's limits (2,576 px on the long
// edge, 4,784 tokens) is scaled down first, keeping its aspect ratio.
export function visualTokens(w, h, { longEdge = 2576, maxTokens = 4784 } = {}) {
  if (!(w > 0 && h > 0)) return 0;
  const cost = (k) => Math.ceil((w * k) / 28) * Math.ceil((h * k) / 28);
  let s = Math.min(1, longEdge / Math.max(w, h));
  if (cost(s) > maxTokens) {
    let lo = 0,
      hi = s;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (cost(mid) > maxTokens) hi = mid;
      else lo = mid;
    }
    s = lo;
  }
  return cost(s);
}

// A tiny uncompressed picture is enough to tell whether anything moved: the mean brightness difference, 0 to 1.
export function bmpGray(buf) {
  const off = buf.readUInt32LE(10),
    w = buf.readInt32LE(18),
    h = Math.abs(buf.readInt32LE(22)),
    bpp = buf.readUInt16LE(28);
  if (bpp !== 24 && bpp !== 32) throw Error("unsupported bitmap depth " + bpp);
  const row = Math.floor((bpp * w + 31) / 32) * 4,
    step = bpp / 8,
    px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = off + y * row + x * step;
    px[y * w + x] = (buf[i] + buf[i + 1] + buf[i + 2]) / 3;
  }
  return { w, h, px };
}
export function changeScore(a, b) {
  if (!a || !b || a.px.length !== b.px.length) return 1;
  let d = 0;
  for (let i = 0; i < a.px.length; i++) d += Math.abs(a.px[i] - b.px[i]);
  return d / (a.px.length * 255);
}

// One picture described by a model on this Mac.
async function describeHere(model, ask, picture) {
  let r;
  try {
    r = await fetch(new URL("/api/chat", HOST), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: false, think: false, messages: [{ role: "user", content: ask, images: [picture] }], options: { temperature: 0, num_predict: 80 } }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (e) {
    throw Error(e.name === "TimeoutError" ? "Ollama が 60 秒のうちに答えませんでした" : "Ollama に届きません");
  }
  const j = await r.json();
  if (j.error) throw Error("Ollama: " + j.error);
  return j.message?.content;
}

const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 20000 }, (e, out, err) => (e ? no(Object.assign(e, { stderr: String(err || "") })) : ok(String(out)))));

export class Vision {
  constructor({ dir, emit = () => {}, settings = () => ({}) }) {
    this.dir = dir;
    this.emit = emit;
    this.settings = settings;
    this.reset();
  }
  reset() {
    this.running = false;
    this.cfg = { source: "screen", windowId: null, label: "画面全体", fps: 1, mode: "changes", maxSide: 1280, threshold: 0.02 };
    this.frames = 0;
    this.keyframes = [];
    this.recent = [];
    this.size = null;
    this.startedAt = null;
    this.sent = { images: 0, tokens: 0, captions: 0 };
    this.last = null;
    this.prev = null;
    this.error = null;
    this.captioning = false;
    this.captionError = null;
  }
  start(cfg = {}) {
    this.stop();
    this.reset();
    Object.assign(this.cfg, Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== undefined && v !== null)));
    if (!MODES.includes(this.cfg.mode)) this.cfg.mode = "changes";
    this.cfg.fps = Math.max(0.2, Math.min(5, +this.cfg.fps || 1));
    for (const d of ["frames", "keyframes"]) {
      rmSync(join(this.dir, d), { recursive: true, force: true });
      mkdirSync(join(this.dir, d), { recursive: true });
    }
    this.running = true;
    this.startedAt = Date.now();
    const loop = async () => {
      if (!this.running) return;
      const t0 = Date.now();
      try {
        await this.tick();
        this.error = null;
      } catch (e) {
        this.error = /could not create image|not authorized|permission/i.test(e.stderr || e.message) ? "画面収録の許可がありません（システム設定 › プライバシーとセキュリティ › 画面収録）" : String(e.stderr || e.message).slice(0, 200);
      }
      this.emit({ type: "vision", stats: this.stats() });
      if (this.running) this.timer = setTimeout(loop, Math.max(50, 1000 / this.cfg.fps - (Date.now() - t0)));
    };
    loop();
    return this.stats();
  }
  stop() {
    this.running = false;
    clearTimeout(this.timer);
    return this.stats();
  }
  setMode(mode) {
    if (MODES.includes(mode)) this.cfg.mode = mode;
    return this.stats();
  }
  async tick() {
    const name = "f" + String(this.frames + 1).padStart(6, "0");
    const raw = join(this.dir, "frames", name + "-raw.jpg"),
      small = join(this.dir, "frames", name + ".jpg"),
      tiny = join(this.dir, "frames", name + ".bmp");
    await run("screencapture", ["-x", "-o", "-t", "jpg", ...(this.cfg.source === "window" && this.cfg.windowId ? ["-l", String(this.cfg.windowId)] : []), raw]);
    if (!existsSync(raw)) throw Object.assign(Error("could not create image"), { stderr: "could not create image" });
    this.frames++;
    await run("sips", ["-Z", String(this.cfg.maxSide), raw, "--out", small]);
    rmSync(raw, { force: true });
    if (!this.size) {
      const g = await run("sips", ["-g", "pixelWidth", "-g", "pixelHeight", small]);
      this.size = { w: +/pixelWidth: (\d+)/.exec(g)?.[1] || 0, h: +/pixelHeight: (\d+)/.exec(g)?.[1] || 0 };
    }
    await run("sips", ["-s", "format", "bmp", "-z", "18", "32", small, "--out", tiny]);
    const gray = bmpGray(readFileSync(tiny));
    rmSync(tiny, { force: true });
    const score = this.prev ? changeScore(gray, this.prev) : 1;
    const frame = { name, at: Date.now(), score: +score.toFixed(4), path: small };
    this.recent.push(frame);
    // Only the last 30 frames are kept on disk; key frames are kept apart.
    while (this.recent.length > 30) rmSync(this.recent.shift().path, { force: true });
    this.last = frame;
    if (score >= this.cfg.threshold) {
      this.prev = gray;
      const kept = join(this.dir, "keyframes", name + ".jpg");
      copyFileSync(small, kept);
      const key = { ...frame, path: kept, caption: null };
      this.keyframes.push(key);
      while (this.keyframes.length > 50) rmSync(this.keyframes.shift().path, { force: true });
      if (this.cfg.mode === "local-text") this.caption(key);
    }
  }
  // Who describes the frames: a model on this Mac, or one the picture has to be sent to.
  describer() {
    const model = this.settings().visionModel || "qwen3.5:4b";
    return { model, here: placeOf(model) === "ollama" && !isOllamaCloud(model) };
  }
  // The describing model turns a key frame into one sentence; the cloud model reads that instead of the picture. What
  // went wrong is shown (captionError) until a frame is described again.
  async caption(key) {
    if (this.captioning) return;
    this.captioning = true;
    try {
      const { model, here } = this.describer();
      if (!usable("vision", model)) throw Error(model + " は、この役では使えません。設定で、画面を説明するモデルをほかの物に替えてください");
      const before = this.keyframes.filter((k) => k.caption).at(-1)?.caption;
      const ask = "この画面で起きていることを日本語の 1 文で。" + (before ? "前のコマの説明: " + before + "。変わったことを中心に。" : "");
      const picture = readFileSync(key.path).toString("base64");
      const said = here ? await describeHere(model, ask, picture) : (await chat({ model, user: ask, images: ["data:image/jpeg;base64," + picture], timeoutMs: CAPTION_MS })).value;
      key.caption = String(said || "").trim().slice(0, 200) || null;
      this.captionError = key.caption ? null : "返事が空でした";
    } catch (e) {
      key.caption = null;
      this.captionError = e.timedOut ? `モデルが ${CAPTION_MS / 1000} 秒のうちに答えませんでした` : String(e.message || e).slice(0, 300);
    } finally {
      this.captioning = false;
      this.emit({ type: "vision", stats: this.stats() });
    }
  }
  // What continuous watching would cost per minute in each mode, from what was actually seen so far.
  estimates() {
    const minutes = this.startedAt ? Math.max(1 / 60, (Date.now() - this.startedAt) / 60000) : 1;
    const per = this.size ? visualTokens(this.size.w, this.size.h) : 0;
    const framesPerMin = this.frames / minutes,
      keysPerMin = this.keyframes.length / minutes;
    return { tokensPerImage: per, perMinute: { all: Math.round(framesPerMin * per), changes: Math.round(keysPerMin * per), "local-text": Math.round(keysPerMin * CAPTION_TOKENS), "local-only": 0 } };
  }
  stats() {
    return {
      running: this.running,
      ...this.cfg,
      frames: this.frames,
      keyframes: this.keyframes.length,
      captions: this.keyframes.filter((k) => k.caption).length,
      size: this.size,
      ...this.estimates(),
      sent: this.sent,
      last: this.last ? { name: this.last.name, score: this.last.score, at: this.last.at } : null,
      lastKey: this.keyframes.at(-1) ? { name: this.keyframes.at(-1).name, caption: this.keyframes.at(-1).caption } : null,
      error: this.error,
      describer: this.describer(),
      captionError: this.captionError,
    };
  }
  framePath(name) {
    const hit = [...this.keyframes, ...this.recent].find((f) => f.name === name);
    return hit && existsSync(hit.path) ? hit.path : null;
  }
  // What the cloud model may see right now, as the routing allows; each image is counted as it is handed over.
  forCloud(count = 2) {
    const n = Math.max(1, Math.min(4, +count || 2));
    const mode = this.cfg.mode;
    if (mode === "local-only") return { refused: "録画はこの Mac の中だけに置く設定です" };
    if (mode === "local-text") {
      const lines = this.keyframes.filter((k) => k.caption).slice(-8).map((k) => new Date(k.at).toTimeString().slice(0, 8) + " " + k.caption);
      this.sent.captions += lines.length;
      this.sent.tokens += lines.length * CAPTION_TOKENS;
      return { text: lines.length ? lines.join("\n") : "まだ説明がありません（画面を説明するモデルが、変化したコマを読んでいます）" };
    }
    const pool = mode === "all" ? this.recent : this.keyframes;
    const picked = pool.slice(-n).filter((f) => existsSync(f.path));
    const per = this.size ? visualTokens(this.size.w, this.size.h) : 0;
    this.sent.images += picked.length;
    this.sent.tokens += picked.length * per;
    return { images: picked.map((f) => ({ name: f.name, at: f.at, data: readFileSync(f.path).toString("base64") })), tokens: picked.length * per };
  }
}
