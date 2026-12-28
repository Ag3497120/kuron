// The models of this Mac, served by Ollama. Everything of the desktop app that is made for them is in this one file: take it
// out of lib/addons and kuron goes on with the other models. What the file answers is written in lib/addons.js.
import { isOllamaCloud } from "../model-name.js";
import { HOST, NUM_CTX, postLines, stopped } from "../wire.js";

/* ---------- one question, one answer ---------- */
async function chat({ model, system, user, schema, temperature = 0.2, timeoutMs = 300000, think = false, images = [], signal = null }) {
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

/* ---------- a turn with kuron's hands ---------- */
// call(name, args): one of kuron's hands, and what it said
async function turn({ model, system, prompt, hands, images, t0, rounds = 12, models, signal, call }) {
  const tools = hands.map(h => ({ type: "function", function: { name: h.name, description: h.description, parameters: h.input } }));
  const messages = [{ role: "system", content: system }, { role: "user", content: prompt, ...(images.length ? { images: images.map(i => i.replace(/^data:[^,]+,/, "")) } : {}) }];
  for (let i = 0; i < rounds; i++) {
    const r = await fetch(HOST + "/api/chat", { method: "POST", body: JSON.stringify({ model, messages, tools, stream: false, think: false, options: { temperature: 0.2, num_ctx: 32768 } }), signal });
    const j = await r.json(); if (j.error) throw new Error("local LLM: " + j.error); if (j.model) models.add(j.model);
    const m = j.message; messages.push(m);
    if (!m.tool_calls || !m.tool_calls.length) return { text: (m.content || "").trim(), ms: Date.now() - t0, turns: i + 1 };
    for (const tc of m.tool_calls) {
      messages.push({ role: "tool", content: await call(tc.function.name, tc.function.arguments || {}) });
    }
  }
  return { text: "", ms: Date.now() - t0, turns: rounds };
}

/* ---------- one job written ---------- */
// The reply is streamed over plain HTTP: fetch gives up when the first byte takes more than five minutes, and a long
// answer from a local model can take longer than that. The job's signal (a revision, a stop) ends it at once; so does
// the per-call limit, with an error that says so.
async function write(model, p, signal, { system, timeoutMs, numCtx, temperature = 0, seed = null } = {}) {
  const url = new URL(HOST);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("Delegation runs only against a local Ollama");
  const limit = AbortSignal.timeout(timeoutMs);
  const body = JSON.stringify({
    model,
    stream: true,
    think: false,
    format: { type: "object", properties: { files: { type: "array", items: { type: "object", required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } } }, blocked: { type: "string" } } },
    messages: [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify(p) },
    ],
    options: { temperature, ...(seed !== null ? { seed } : {}), num_ctx: numCtx, num_predict: 8192 },
  });
  let content = "",
    last = {},
    failed = null;
  try {
    // Nothing is thrown from inside the stream's handler; an error line is kept and raised once the reply has ended.
    await postLines(new URL("/api/chat", url).href, body, AbortSignal.any([signal ?? new AbortController().signal, limit]), (line) => {
      let part;
      try {
        part = JSON.parse(line);
      } catch {
        return;
      }
      if (part.error) failed = "Ollama: " + part.error;
      content += part.message?.content ?? "";
      last = part;
    });
  } catch (e) {
    if (limit.aborted && !signal?.aborted) throw Error("the local model took longer than " + Math.round(timeoutMs / 60000) + " minutes");
    throw e;
  }
  if (failed) throw Error(failed);
  const models = last.model ? [last.model] : [];
  if (last.done_reason === "length") {
    return { reply: null, cut: true, tokens: { in: last.prompt_eval_count ?? 0, out: last.eval_count ?? 0 }, models };
  }
  let reply = null;
  try {
    reply = JSON.parse(content);
  } catch {}
  return { reply, tokens: { in: last.prompt_eval_count ?? 0, out: last.eval_count ?? 0 }, models };
}

// Before a local model writes a job, it may look up on the web what the job needs and the repository does not show.
// A few rounds of tool calls through Ollama; the notes go to the writer with the job. "" when nothing was needed.
async function research(model, p, signal) {
  const tools = [
    { type: "function", function: { name: "web_search", description: "Search the web. Returns titles, addresses and a sentence from each.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
    { type: "function", function: { name: "web_fetch", description: "Read one web page as text.", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } } },
  ];
  const { webSearch, webFetch, searchText, pageText } = await import("../web.js"); // (when asked for: that file reaches models too)
  const messages = [
    { role: "system", content: "Another step will write the code for this job. Before it does, look up on the web only what the job needs and the repository does not show: an outside API's exact names and shapes, a library's current usage, a file format. Use web_search and web_fetch. Then reply with short notes (40 lines at most) and the addresses you used. If the job needs nothing from the web, reply NONE." },
    { role: "user", content: JSON.stringify({ goal: p.goal, spec: p.spec, files: (p.files || []).map((f) => f.path), context: (p.context || []).map((c) => c.path) }) },
  ];
  for (let round = 0; round < 6; round++) {
    const r = await fetch(new URL("/api/chat", HOST), { method: "POST", body: JSON.stringify({ model, messages, tools, stream: false, think: false, options: { temperature: 0, num_ctx: 16384 } }), signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(300000)]) });
    const j = await r.json();
    if (j.error) throw Error("local LLM: " + j.error);
    const m = j.message || {};
    messages.push(m);
    if (!m.tool_calls?.length) {
      const notes = String(m.content || "").trim();
      return /^NONE\b/i.test(notes) ? "" : notes.slice(0, 6000);
    }
    for (const tc of m.tool_calls) {
      const a = tc.function?.arguments || {};
      let out;
      try {
        out = tc.function?.name === "web_fetch" ? pageText(await webFetch({ url: a.url, maxChars: 8000 }, { signal })) : searchText(await webSearch({ query: a.query, count: 5 }, { signal }));
      } catch (e) {
        out = "error: " + e.message;
      }
      messages.push({ role: "tool", content: out });
    }
  }
  return "";
}

/* ---------- a picture ---------- */
// One picture described by a model on this Mac.
async function describe(model, ask, picture) {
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

/* ---------- the designer ---------- */
// It runs in the same Claude Code harness, pointed at Ollama's Anthropic-compatible API (no cost, slower). Claude Code's own
// long system prompt is replaced by this preface, so a local model reads little.
const PREFACE = `You run inside Claude Code's harness on a model served on this Mac. Your tools: Read, Glob and Grep to read files in the open folder, and the kuron hands (mcp__kuron__…). Call a tool by its exact name with JSON arguments that match its schema; call one tool at a time when a later call needs an earlier answer. Keep each reply short.`;
const env = (model) => ({ ANTHROPIC_BASE_URL: HOST.replace(/\/$/, ""), ANTHROPIC_AUTH_TOKEN: "ollama", ANTHROPIC_API_KEY: "", ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_HAIKU_MODEL: model, CLAUDE_CODE_SUBAGENT_MODEL: model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });

/* ---------- what is here ---------- */
async function list(ms = 3000) {
  try { return (await (await fetch(HOST + "/api/tags", { signal: AbortSignal.timeout(ms) })).json()).models.map((m) => m.name) }
  catch { return null }
}
const tag = (m) => (String(m).includes(":") ? m : m + ":latest");
const here = (name, have) => (have || []).map(tag).includes(tag(name));

export default {
  id: "ollama",
  models: {
    place: "ollama", // the names that say no other place (lib/model-name.js)
    roles: ["designer", "implementer", "event", "vision"],
    runs: "Ollama",
    chat, turn, write, research, describe, list, here,
    leaves: isOllamaCloud, // Ollama's own cloud: what such a model is given leaves this Mac
    harness: (model) => ({ env: env(model), preface: PREFACE }),
    async missing(model) {
      const have = await list();
      if (!have) return "cannot reach Ollama at " + HOST + ` (needed for "${model}"; other models are named claude-…, codex:<model>, anthropic:<model>, openai:<model>, gemini:<model>, openrouter:<model>, groq:<model>, lmstudio:<model>)`;
      return here(model, have) ? null : `Ollama has no model "${model}". It has: ${have.join(", ") || "(none)"}`;
    },
    // where the model a role has runs, for the person
    note: (model, have) =>
      isOllamaCloud(model) ? "Ollama のクラウドで動きます（渡した物はこの Mac の外へ送られます）" + (have && !here(model, have) ? "。この Mac の Ollama に入っていません" : "")
        : have && here(model, have) ? "この Mac の Ollama で動きます（入っています）"
        : have ? "この Mac の Ollama に入っていません" : "この Mac の Ollama のモデルとして扱います（Ollama が動いていないので、入っているか確かめられません）",
  },
  // its line under つなぐ in the settings
  async status() {
    const have = await list(2500);
    return { ok: !!have, name: "Ollama（この Mac のモデル）", state: have ? `動いています（モデル ${have.length} 個）` : "動いていません",
      how: have ? "設計役・実装役・演じる役・画面を説明する役のどれにも、この Mac のモデルを下の欄で選べます。" : "ollama.com から Ollama を入れて開いてください。モデルは、例えばターミナルで ollama pull qwen4:35b-a3b で入ります。" };
  },
};
