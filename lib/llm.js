// Model backends. Where a model runs is read from its name (see `provider`); nothing here prefers one maker.
import { spawn, execFileSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { writeFileSync, mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { cleanName, isClaudeName, placeOf } from "./model-name.js";

// Whoever starts a model's work can hear the signs of life it gives: heard.run((line) => …, work) hears every line that a
// claude, a codex, a local model or a check prints during that work, whichever function calls it. Nobody listening, nothing changes.
export const heard = new AsyncLocalStorage();

export const HOST = process.env.KURON_OLLAMA || "http://localhost:11434";
export const NUM_CTX = +(process.env.KURON_NUM_CTX || 16384);
export const PRESETS = {
  claude: { compile: "claude-sonnet-5-5", cpu: "claude-haiku-5-5" },
  anthropic: { compile: "anthropic:claude-sonnet-5-5", cpu: "anthropic:claude-haiku-5-5" },
  local: { compile: "qwen3.8:27b-mlx", cpu: "qwen3.5:4b" },
};
export const DEFAULT_MODEL = process.env.KURON_MODEL || PRESETS.claude.cpu;
export const isClaude = isClaudeName;

// Where a model runs, from its name (lib/model-name.js tells them apart):
//   claude-…, opus, …     Claude Code (`claude -p`), logged in; the short names are Claude Code's own
//   codex:<model>         Codex CLI (`codex exec`), logged in; "codex:" alone uses the model Codex is set to
//   anthropic:<model>     Anthropic API (ANTHROPIC_API_KEY)
//   openai:<model>        OpenAI-compatible API (OPENAI_API_KEY; KURON_OPENAI_BASE_URL for any other compatible server)
//   gemini: / openrouter: / groq: / lmstudio:<model>   the same OpenAI-compatible protocol at that provider
//   Microsoft Copilot     only through the person, in the desktop app (lib/copilot.js): it cannot be called from here
//   anything else         a local model served by Ollama
export const API_PROVIDERS = {
  openai: { base: process.env.KURON_OPENAI_BASE_URL || "https://api.openai.com/v1", key: "OPENAI_API_KEY" },
  gemini: { base: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  openrouter: { base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY" },
  groq: { base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  lmstudio: { base: process.env.KURON_LMSTUDIO_URL || "http://localhost:1234/v1", key: null },
};
export function provider(model) {
  const m = cleanName(model), kind = placeOf(m);
  if (kind !== "codex" && kind !== "api") return { kind, model: m };
  const i = m.indexOf(":"), name = m.slice(0, i), rest = m.slice(i + 1);
  if (kind === "codex") return { kind, model: rest };
  if (name === "anthropic") return { kind: "anthropic", model: rest, key: process.env.ANTHROPIC_API_KEY, keyName: "ANTHROPIC_API_KEY",
    base: (process.env.KURON_ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "") };
  const p = API_PROVIDERS[name];
  return { kind: "openai", name, model: rest, base: p.base.replace(/\/$/, ""), key: p.key ? process.env[p.key] : "", keyName: p.key };
}
export const NOT_CALLED = "Microsoft Copilot answers only through the person, in the desktop app; name another model here";

// What a call that was stopped on request (signal, the caller's own stop) rejects with, whoever's the model is; callers
// tell it from a failure by its name.
const stopped = () => Object.assign(new Error("stopped"), { name: "AbortError" });
// A wait that a stop cuts short; whoever waits looks at the signal next.
const pause = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener("abort", () => { clearTimeout(t); r() }, { once: true }) });

// The answer: { value, ms, cost?, models }. models names the models that answered, as the maker tells it (Claude Code may
// have answered with another one than it was asked for: otherModels in lib/model-name.js); empty when it does not tell.
export async function chat(opts) {
  const p = provider(opts.model);
  if (p.kind === "claude-code") return claudeChat({ ...opts, model: p.model });
  if (p.kind === "codex") return codexChat(p, opts);
  if (p.kind === "ollama") return ollamaChat({ ...opts, model: p.model });
  if (p.kind === "copilot") throw new Error(NOT_CALLED);
  return apiChat(p, opts);
}

/* ---------- hosted APIs (Anthropic, OpenAI-compatible) ---------- */
// One request to a hosted model. `messages` use the provider's own format; returns the raw JSON reply.
export async function apiRequest(p, body, { timeoutMs = 300000, signal = null } = {}) {
  if (p.keyName && !p.key) throw new Error(`${p.keyName} is not set (needed for ${p.kind === "anthropic" ? "anthropic" : p.name}:${p.model})`);
  const url = p.kind === "anthropic" ? p.base + "/v1/messages" : p.base + "/chat/completions";
  const headers = p.kind === "anthropic" ? { "content-type": "application/json", "x-api-key": p.key, "anthropic-version": "2023-06-01" }
    : { "content-type": "application/json", ...(p.key ? { authorization: "Bearer " + p.key } : {}) };
  const hear = heard.getStore();
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw stopped();
    if (attempt) hear?.({ type: "system", subtype: "api_retry", attempt, max_retries: 3 });
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), timeoutMs);
    let r, j;
    try { r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model: p.model, ...body }), signal: signal ? AbortSignal.any([ac.signal, signal]) : ac.signal }); j = await r.json().catch(() => ({})) }
    catch (e) { if (signal?.aborted) continue; if (attempt < 3) { await pause(1500 * 2 ** attempt, signal); continue } throw new Error(e.name === "AbortError" ? "the model timed out" : "cannot reach " + url) }
    finally { clearTimeout(timer) }
    if (signal?.aborted) continue;
    // rate limits, overload and server errors are transient: back off and try again
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await pause(1500 * 2 ** attempt, signal); continue }
    hear?.({ type: "piece" });
    if (!r.ok) throw new Error(`${p.kind === "anthropic" ? "anthropic" : p.name}: ${r.status} ${JSON.stringify(j.error || j).slice(0, 300)}`);
    return j;
  }
}
// The tolerant JSON reading used when a provider is simply asked for JSON: the whole reply, a fenced block, or {…}.
export function readJson(text) {
  const s = String(text || "").trim();
  for (const c of [s, (/```(?:json)?\s*([\s\S]*?)```/.exec(s) || [])[1], s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)]) { if (!c) continue; try { return JSON.parse(c) } catch { } }
  return null;
}
async function apiChat(p, { system, user, schema, images = [], timeoutMs = 300000, signal = null }) {
  const ask = schema ? `${user}\n\nReply with only one JSON value matching this JSON Schema, no other text:\n${JSON.stringify(schema)}` : user;
  const t0 = Date.now(), models = new Set();
  for (let attempt = 0; attempt < 2; attempt++) {
    let text, j;
    if (p.kind === "anthropic") {
      const content = [...images.map(imageBlockAnthropic).filter(Boolean), { type: "text", text: ask }];
      j = await apiRequest(p, { max_tokens: 8192, ...(system ? { system } : {}), messages: [{ role: "user", content }] }, { timeoutMs, signal });
      text = (j.content || []).filter(b => b.type === "text").map(b => b.text).join("");
    } else {
      const content = images.length ? [{ type: "text", text: ask }, ...images.map(d => ({ type: "image_url", image_url: { url: String(d) } }))] : ask;
      j = await apiRequest(p, { messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content }] }, { timeoutMs, signal });
      text = j.choices?.[0]?.message?.content || "";
    }
    if (j.model) models.add(j.model);
    if (!schema) return { value: text, ms: Date.now() - t0, models: [...models] };
    const v = readJson(text); if (v != null) return { value: v, ms: Date.now() - t0, models: [...models] };
  }
  throw new Error("the model did not return the requested JSON");
}
export function imageBlockAnthropic(d) {
  const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(String(d)); if (!m) return null;
  return { type: "image", source: { type: "base64", media_type: m[1] === "image/jpg" ? "image/jpeg" : m[1], data: m[2] } };
}

/* ---------- local (Ollama) ---------- */
// POST and hand each line of the streamed reply to onLine. No deadline of its own: the caller's signal ends it.
export function postLines(url, payload, signal, onLine) {
  const hear = heard.getStore();
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, { method: "POST", headers: { "content-type": "application/json" }, signal }, res => {
      let rest = "";
      res.setEncoding("utf8");
      res.on("data", d => { hear?.({ type: "piece" }); rest += d; for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) { const line = rest.slice(0, i).trim(); if (line) onLine(line) } });
      res.on("end", () => { try { if (rest.trim()) onLine(rest.trim()); resolve() } catch (e) { reject(e) } });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(payload);
  });
}
async function ollamaChat({ model, system, user, schema, temperature = 0.2, timeoutMs = 300000, think = false, images = [], signal = null }) {
  const body = {
    model, stream: false, think, options: { temperature, num_ctx: NUM_CTX },
    messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: user, ...(images.length ? { images: images.map(i => String(i).replace(/^data:[^,]+,/, "")) } : {}) }],
  };
  if (schema) body.format = schema;
  // fetch gives up when the first byte takes more than five minutes, and a large local model can take longer
  // than that before its first word. A reply that is allowed more time is read as a stream over plain HTTP.
  const long = timeoutMs > 300000;
  if (long) body.stream = true;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) throw stopped();
    const ac = new AbortController(), stop = () => ac.abort();
    const timer = setTimeout(stop, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    let j;
    try {
      if (long) {
        let content = "", last = {};
        await postLines(HOST + "/api/chat", JSON.stringify(body), ac.signal, line => {
          const part = JSON.parse(line);
          if (part.error) last = part; else { content += part.message?.content ?? ""; last = { ...part, message: { content } } }
        });
        j = last;
      } else {
        const r = await fetch(HOST + "/api/chat", { method: "POST", body: JSON.stringify(body), signal: ac.signal });
        j = await r.json();
      }
    } catch (e) {
      if (signal?.aborted) throw stopped();
      throw new Error(e.name === "AbortError" ? "local LLM timed out" : "cannot reach the local LLM at " + HOST);
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop) }
    if (j.error && /think/i.test(j.error) && "think" in body) { delete body.think; attempt--; continue }
    if (j.error) throw new Error("local LLM: " + j.error);
    const text = j.message?.content ?? "", about = { ms: Math.round((j.total_duration || 0) / 1e6), models: j.model ? [j.model] : [] };
    if (!schema) return { value: text, ...about };
    try { return { value: JSON.parse(text), ...about } }
    catch { if (attempt === 1) throw new Error("local LLM did not return JSON") }
  }
}

// Can this model run on this machine right now? Returns null, or what is missing in words.
const has = {};
export const hasCommand = bin => has[bin] ??= (() => { try { execFileSync(bin, ["--version"], { stdio: "ignore" }); return true } catch { return false } })();
export const CLAUDE_BIN = () => process.env.KURON_CLAUDE || "claude", CODEX_BIN = () => process.env.KURON_CODEX || "codex";
export async function missingFor(model) {
  const p = provider(model);
  if (!String(model || "").trim()) return "the model name is empty";
  if (p.kind === "claude-code") return hasCommand(CLAUDE_BIN()) ? null : "Claude Code (`claude`) is not installed";
  if (p.kind === "codex") return hasCommand(CODEX_BIN()) ? null : "the Codex CLI (`codex`) is not installed";
  if (p.kind === "copilot") return NOT_CALLED;
  if (p.kind === "anthropic" || p.kind === "openai") return !p.model ? `name a model after "${model}"` : p.keyName && !p.key ? `${p.keyName} is not set (needed for ${model})` : null;
  const have = await models();
  if (!have) return "cannot reach Ollama at " + HOST + ` (needed for "${model}"; other models are named claude-…, codex:<model>, anthropic:<model>, openai:<model>, gemini:<model>, openrouter:<model>, groq:<model>, lmstudio:<model>)`;
  return have.includes(p.model) || have.includes(p.model + ":latest") ? null : `Ollama has no model "${model}". It has: ${have.join(", ") || "(none)"}`;
}
// What can be chosen here, for the model picker.
export async function available() {
  return { claudeCode: hasCommand(CLAUDE_BIN()), codex: hasCommand(CODEX_BIN()), ollama: (await models()) || [],
    apis: [["anthropic", "ANTHROPIC_API_KEY"], ...Object.entries(API_PROVIDERS).map(([n, p]) => [n, p.key])].map(([name, key]) => ({ name, key, ready: !key || !!process.env[key] })) };
}

export async function models() {
  try { const r = await fetch(HOST + "/api/tags"); const j = await r.json(); return j.models.map(m => m.name) }
  catch { return null }
}

/* ---------- Claude (through Claude Code) ---------- */
// Structured output only accepts property keys matching ^[a-zA-Z0-9_.-]{1,64}$, so names written in
// Japanese, Chinese, Korean… are swapped for k0, k1… on the way out (the real name goes into the
// description) and swapped back on the way in.
const SAFE = /^[a-zA-Z0-9_.-]{1,64}$/;
export function encodeSchema(schema) {
  let n = 0;
  const enc = s => {
    if (!s || typeof s !== "object") return { s, dec: v => v };
    if (s.type === "object" && s.properties) {
      const map = {}, props = {}, decs = {};
      for (const [k, v] of Object.entries(s.properties)) {
        const key = SAFE.test(k) ? k : "k" + (n++);
        const sub = enc(v);
        map[key] = k; decs[key] = sub.dec;
        props[key] = key === k ? sub.s : { ...sub.s, description: (sub.s.description ? sub.s.description + " — " : "") + "field name: " + k };
      }
      const out = { ...s, properties: props, additionalProperties: false };
      if (s.required) out.required = s.required.map(k => Object.keys(map).find(x => map[x] === k)).filter(Boolean);
      return { s: out, dec: v => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [map[k] ?? k, (decs[k] || (y => y))(x)])) : v };
    }
    if (s.type === "array" && s.items) { const sub = enc(s.items); return { s: { ...s, items: sub.s }, dec: v => Array.isArray(v) ? v.map(sub.dec) : v } }
    return { s, dec: v => v };
  };
  const r = enc(schema);
  return { schema: r.s, decode: r.dec };
}

const MAX_PARALLEL = +(process.env.KURON_CLAUDE_PARALLEL || 10);
let running = 0; const waiting = [];
const slot = signal => new Promise((ok, no) => {
  if (signal?.aborted) return no(stopped());
  if (running < MAX_PARALLEL) { running++; return ok() }
  const enter = () => { signal?.removeEventListener("abort", leave); ok() };
  const leave = () => { waiting.splice(waiting.indexOf(enter), 1); no(stopped()) };
  waiting.push(enter); signal?.addEventListener("abort", leave, { once: true });
});
const release = () => { const next = waiting.shift(); if (next) next(); else running-- };

/* ---------- Codex (through the Codex CLI) ---------- */
// One `codex exec` run. The prompt goes in on stdin, the last message comes back from a file. signal: as in runClaude.
export function runCodex(p, input, { timeoutMs = 300000, effort = "low", config = [], images = [], signal = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stopped());
    const outFile = join(mkdtempSync(join(tmpdir(), "kuron-codex-")), "last.txt"), img = imageFiles(images);
    const clear = () => { rmSync(dirname(outFile), { recursive: true, force: true }); img?.remove() };
    const args = ["exec", "--skip-git-repo-check", "-s", "read-only", ...(p.model ? ["-m", p.model] : []), "-c", `model_reasoning_effort="${effort}"`,
      ...config.flatMap(c => ["-c", c]), ...(img ? img.files.flatMap(f => ["-i", f]) : []), "-o", outFile, "-"];
    const c = spawn(CODEX_BIN(), args, { cwd: tmpdir(), env: process.env });
    let log = "";
    const kill = why => { done(); c.kill("SIGTERM"); reject(why) }, stop = () => kill(stopped());
    const t = setTimeout(() => kill(new Error("codex timed out")), timeoutMs);
    const done = () => { clearTimeout(t); signal?.removeEventListener("abort", stop) };
    signal?.addEventListener("abort", stop, { once: true });
    const hear = heard.getStore(), take = d => { hear?.({ type: "piece" }); log += d };
    c.stdout.on("data", take); c.stderr.on("data", take);
    c.on("error", e => { done(); clear(); reject(new Error("codex command not found: " + e.message)) });
    c.stdin.on("error", () => { });   // a codex stopped while it still reads its input closes the pipe
    c.on("close", code => {
      done();
      const text = existsSync(outFile) ? readFileSync(outFile, "utf8").trim() : null;
      clear();
      if (text === null) { const m = /ERROR: (.*)/.exec(log); return reject(new Error("codex: " + (m ? m[1] : log || "exit " + code).slice(-400))) }
      resolve(text);
    });
    c.stdin.end(input);
  });
}
async function codexChat(p, { system, user, schema, timeoutMs = 300000, images = [], signal = null }) {
  const t0 = Date.now();
  const ask = (system ? system + "\n\n" : "") + "Do not use any tools.\n\n" + user + (schema ? "\n\nReply with only one JSON value of this shape, nothing else:\n" + JSON.stringify(schema) : "");
  for (let attempt = 0; ; attempt++) {
    const text = await runCodex(p, ask, { timeoutMs, images, signal });
    if (!schema) return { value: text, ms: Date.now() - t0, models: [] };
    const v = readJson(text); if (v != null) return { value: v, ms: Date.now() - t0, models: [] };
    if (attempt === 1) throw new Error("codex did not return the requested JSON");
  }
}

// The environment every claude kuron starts gets. CLAUDE_CODE_EFFORT_LEVEL would win over --effort without a word, so the
// depth chosen for a role would not be the one it thinks at.
export function claudeEnv() { const { CLAUDE_CODE_EFFORT_LEVEL, ...env } = process.env; return env }
// What claude wrote to standard error that says something. It writes one line there for every model newer than itself, and
// answers all the same: taken for the reason of a failure, that line would hide the real one.
export const claudeSaid = err => err.split("\n").filter(l => !l.startsWith("[claude-code:unrecognized_model]")).join("\n").trim();
// A claude that is still at work when kuron itself ends has nobody left to answer: it ends too.
const calls = new Set();
process.on("exit", () => { for (const p of calls) p.kill("SIGTERM") });
// signal: the caller's own stop. It ends the running claude at once (SIGTERM), and the call rejects with an AbortError.
// A call past its time limit is ended the same way; its error says so in timedOut (the limit, in ms).
export function runClaude(args, input, { timeoutMs = 300000, cwd = tmpdir(), signal = null } = {}) {
  // heard: claude tells what it is doing line by line, and gives the same result as its last line
  const hear = heard.getStore(), fmt = args.indexOf("--output-format") + 1;
  if (hear && args[fmt] === "json") args = [...args.slice(0, fmt), "stream-json", "--verbose", "--include-partial-messages", ...args.slice(fmt + 1)];
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stopped());
    const p = spawn(process.env.KURON_CLAUDE || "claude", args, { cwd, env: claudeEnv() });
    calls.add(p); p.on("close", () => calls.delete(p));
    let out = "", err = "";
    const kill = why => { done(); p.kill("SIGTERM"); reject(why) };
    const stop = () => kill(stopped());
    const t = setTimeout(() => kill(Object.assign(new Error("claude timed out"), { timedOut: timeoutMs })), timeoutMs);
    const done = () => { clearTimeout(t); signal?.removeEventListener("abort", stop) };
    signal?.addEventListener("abort", stop, { once: true });
    for (const s of [p.stdout, p.stderr]) s.setEncoding("utf8"); // a character can arrive in two halves
    let rest = "";
    p.stdout.on("data", d => {
      if (!hear) return out += d;
      rest += d;
      // what was only told on the way is heard and let go; the lines that can hold the answer are kept
      for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) { const l = rest.slice(0, i); hear(l); if (!l.startsWith('{"type":"stream_event"')) out += l + "\n" }
    });
    p.stderr.on("data", d => err += d);
    p.on("error", e => { done(); reject(new Error("claude command not found: " + e.message)) });
    p.on("close", code => { done(); resolve({ code, out: out + rest, err: claudeSaid(err) }) });
    p.stdin.on("error", () => { });   // a claude stopped while it still reads its input closes the pipe
    p.stdin.end(input);
  });
}

// Images (data URLs) are written to a temporary folder that Claude may read, and nothing else. Whoever asks for them takes
// the folder away (remove) once the call is over: the frames of a screen that is watched for hours would pile up there.
function imageFiles(images) {
  if (!images || !images.length) return null;
  const dir = mkdtempSync(join(tmpdir(), "kuron-img-")), remove = () => rmSync(dir, { recursive: true, force: true });
  const files = images.slice(0, 4).map((d, i) => {
    const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/.exec(String(d));
    if (!m) return null;
    const f = join(dir, `image-${i}.${m[1] === "jpeg" ? "jpg" : m[1]}`);
    writeFileSync(f, Buffer.from(m[2], "base64")); return f;
  }).filter(Boolean);
  if (!files.length) remove();
  return files.length ? { dir, files, remove } : null;
}

// How claude (2.1.352) says that a reply, or what it was given to read, is longer than its model takes. It is as long the
// next time, and each time costs all of it: such a call is not tried again.
const TOO_LONG = /exceeded the [\d,]+ output token maximum|reached its context window limit|prompt is too long/i;
async function claudeChat({ model, system, user, schema, effort, timeoutMs = 300000, images = [], web = false, signal = null }) {
  const enc = schema ? encodeSchema(schema) : null;
  const img = imageFiles(images);
  if (img) user = `Look at ${img.files.length > 1 ? "these images" : "this image"} first with the Read tool: ${img.files.join(", ")}\n\n` + user;
  // web: Claude Code's own search and page reading, when the person allowed the web for this call's role
  const tools = [...(img ? ["Read"] : []), ...(web ? ["WebSearch", "WebFetch"] : [])];
  const args = ["-p", "--model", model, "--tools", tools.join(","), ...(tools.length ? ["--allowedTools", tools.join(",")] : []), ...(img ? ["--add-dir", img.dir] : []), "--no-session-persistence", "--output-format", "json",
    "--effort", effort || process.env.KURON_CLAUDE_EFFORT || "low", "--system-prompt", system || "Answer the request."];
  if (enc) args.push("--json-schema", JSON.stringify(enc.schema));
  const ATTEMPTS = 4;
  const wait = i => pause(1500 * 2 ** i, signal);
  let placed = false;
  try {
    await slot(signal);
    placed = true;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const last = attempt === ATTEMPTS - 1;
      const t0 = Date.now();
      const { code, out, err } = await runClaude(args, user, { timeoutMs, signal });
      let res = null;
      for (const line of out.split("\n").reverse()) { const l = line.trim(); if (!l.startsWith("{")) continue; try { const d = JSON.parse(l); if (d.type === "result") { res = d; break } } catch { } }
      if (!res) { if (last) throw new Error("claude: " + (err || out || "exit " + code).slice(-300)); await wait(attempt); continue }
      if (res.is_error) {
        if (/not logged in/i.test(res.result || "")) throw new Error("claude is not logged in (run `claude` once and /login)");
        // network, overload and server errors are transient: back off and try again
        if (last || TOO_LONG.test(res.result || "")) throw new Error("claude: " + String(res.result).slice(0, 300));
        await wait(attempt); continue;
      }
      const about = { ms: Date.now() - t0, cost: res.total_cost_usd, models: Object.keys(res.modelUsage ?? {}) };
      if (!enc) return { value: res.result, ...about };
      let v = res.structured_output;
      if (v == null) try { v = JSON.parse(res.result) } catch { }
      if (v != null) return { value: enc.decode(v), ...about };
      if (res.stop_reason === "max_tokens") throw new Error("claude: the reply reached the model's output limit before it was complete");
      if (last) throw new Error("claude did not return the requested JSON");
    }
  } finally { if (placed) release(); img?.remove() }
}
