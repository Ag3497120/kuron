// The web for any model, when the person turned web search on for a role. A search goes through Claude Code's own
// search on the person's login (a small Haiku turn), or through Ollama's web search API when OLLAMA_API_KEY is set;
// a page is read here and handed over as text. Pages on this Mac or the local network are never read: the hands of a
// running turn and the local model servers live there. Kuron decides nothing about what is found.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { lookup } from "node:dns";
import { isIP } from "node:net";
import { runClaude, HOST } from "./llm.js";

const LOCAL_OK = () => process.env.KURON_WEB_ALLOW_LOCAL === "1"; // only the checks, against a server they start
const MAX_BYTES = 3 * 1024 * 1024;

// Addresses that are this Mac, the local network or not routable: loopback, private, link-local, carrier NAT,
// multicast and reserved ranges (and IPv6 forms of the same).
export function privateAddress(ip) {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return privateAddress(mapped[1]);
    return s === "::" || s === "::1" || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || s.startsWith("64:ff9b:");
  }
  return true;
}

// The address is checked when the connection is made, so a name that later points somewhere else is refused too.
function guardedLookup(host, opts, cb) {
  lookup(host, { ...opts, all: false }, (err, address, family) => {
    if (err) return cb(err);
    if (!LOCAL_OK() && privateAddress(address)) return cb(Object.assign(Error("refused: " + host + " is on this Mac or the local network"), { code: "KURON_LOCAL" }));
    cb(null, address, family);
  });
}

function get(url, { signal, headers = {} } = {}) {
  return new Promise((ok, bad) => {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return bad(Error("only http and https pages can be read"));
    const bare = u.hostname.replace(/^\[|\]$/g, "");
    if (isIP(bare) && !LOCAL_OK() && privateAddress(bare)) return bad(Error("refused: " + bare + " is on this Mac or the local network"));
    if (!LOCAL_OK() && /^(localhost|.*\.local|.*\.localhost|.*\.internal)$/i.test(bare)) return bad(Error("refused: " + bare + " is on this Mac or the local network"));
    const req = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, { method: "GET", lookup: guardedLookup, signal, headers: { "user-agent": "kuron (web reader)", accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5", ...headers } }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (d) => {
        size += d.length;
        if (size > MAX_BYTES) { res.destroy(); return; }
        chunks.push(d);
      });
      res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), cut: size > MAX_BYTES }));
      res.on("close", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), cut: size > MAX_BYTES }));
      res.on("error", bad);
    });
    req.on("error", bad);
    req.end();
  });
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", copy: "©" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e.toLowerCase()] ?? m));
export function htmlText(html) {
  const title = decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || "").replace(/\s+/g, " ").trim();
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|header|footer|pre|blockquote|table|ul|ol|dt|dd)\s*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");
  const text = decode(body).split("\n").map((l) => l.replace(/[ \t\f\v ]+/g, " ").trim()).filter(Boolean).join("\n");
  return { title, text };
}

// One page as text: http(s) only, redirects followed (each checked again), at most maxChars characters.
export async function webFetch({ url, maxChars = 12000 } = {}, { signal } = {}) {
  if (typeof url !== "string" || !url.trim()) throw Error("give the page's address (url)");
  const limit = Math.max(500, Math.min(40000, +maxChars || 12000));
  const stop = AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(25000)]);
  let at = url.trim();
  for (let hop = 0; hop < 6; hop++) {
    const r = await get(at, { signal: stop });
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      at = new URL(r.headers.location, at).href;
      continue;
    }
    if (r.status >= 400) throw Error("the page answered " + r.status + ": " + at);
    const type = String(r.headers["content-type"] || "");
    const charset = (/charset=([\w-]+)/i.exec(type) || [])[1] || "utf-8";
    let raw;
    try { raw = new TextDecoder(charset).decode(r.body); } catch { raw = new TextDecoder("utf-8").decode(r.body); }
    let title = "", text = raw;
    if (/html|xml/i.test(type) || /^\s*<(!doctype|html)/i.test(raw)) ({ title, text } = htmlText(raw));
    else if (!/^(text\/|application\/(json|ld\+json|xml|javascript))/i.test(type) && type) return { url: at, title: "", text: `(not text: ${type.split(";")[0]}, ${r.body.length} bytes)`, cut: false };
    const cut = text.length > limit || r.cut;
    return { url: at, title, text: text.slice(0, limit) + (cut ? "\n… (cut)" : ""), cut };
  }
  throw Error("too many redirects: " + url);
}

// A file's text from the web (a shared stage, say): https only, never this Mac or the local network, at most `max` bytes.
export async function fetchText(url, { max = MAX_BYTES, signal } = {}) {
  if (!/^https:\/\//i.test(String(url || "").trim())) throw Error("give an https address");
  const stop = AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(25000)]);
  let at = url.trim();
  for (let hop = 0; hop < 6; hop++) {
    const r = await get(at, { signal: stop, headers: { accept: "application/json,text/plain;q=0.9,*/*;q=0.5" } });
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      at = new URL(r.headers.location, at).href;
      if (!/^https:/i.test(at)) throw Error("the address moved to one that is not https");
      continue;
    }
    if (r.status >= 400) throw Error("the address answered " + r.status);
    if (r.cut || r.body.length > max) throw Error("the file is larger than " + Math.round(max / 1e6) + " MB");
    return new TextDecoder("utf-8").decode(r.body);
  }
  throw Error("too many redirects: " + url);
}

// Which search kuron uses: Ollama's when its key is set, else Claude Code's on the person's login.
export const searchWay = () => (process.env.OLLAMA_API_KEY ? "ollama" : "claude");
const SEARCH_SCHEMA = { type: "object", properties: { results: { type: "array", items: { type: "object", properties: { title: { type: "string" }, url: { type: "string" }, snippet: { type: "string" } }, required: ["title", "url"] } } }, required: ["results"] };

export async function webSearch({ query, count = 6 } = {}, { signal } = {}) {
  const q = String(query || "").trim().slice(0, 400);
  if (!q) throw Error("give what to search for (query)");
  const n = Math.max(1, Math.min(10, Math.round(+count || 6)));
  if (searchWay() === "ollama") {
    const r = await fetch("https://ollama.com/api/web_search", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + process.env.OLLAMA_API_KEY }, body: JSON.stringify({ query: q, max_results: n }), signal: AbortSignal.any([signal ?? new AbortController().signal, AbortSignal.timeout(30000)]) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Error("Ollama web search answered " + r.status + ": " + JSON.stringify(j.error || j).slice(0, 200));
    return { way: "ollama", query: q, results: (j.results || []).slice(0, n).map((x) => ({ title: String(x.title || ""), url: String(x.url || ""), snippet: String(x.content || "").replace(/\s+/g, " ").slice(0, 400) })) };
  }
  const system = `You run one web search for another program and report what it found. Search for the query (twice at most), then reply with only the JSON asked for: up to ${n} results, the most useful first, each with the page's title, its address and one or two sentences from it. Never answer from memory.`;
  const args = ["-p", "--model", process.env.KURON_SEARCH_MODEL || "claude-haiku-5-5", "--tools", "WebSearch", "--allowedTools", "WebSearch", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence", "--output-format", "json", "--system-prompt", system, "--json-schema", JSON.stringify(SEARCH_SCHEMA)];
  const { out, err, code } = await runClaude(args, q, { timeoutMs: 150000 });
  let res = null;
  for (const line of out.split("\n").reverse()) { const l = line.trim(); if (!l.startsWith("{")) continue; try { const d = JSON.parse(l); if (d.type === "result") { res = d; break; } } catch {} }
  if (!res) throw Error("the search through Claude did not answer: " + (err || out || "exit " + code).slice(-200));
  if (res.is_error) throw Error("the search through Claude failed: " + String(res.result).slice(0, 200));
  let v = res.structured_output;
  if (v == null) try { v = JSON.parse(res.result); } catch {}
  const results = (v?.results || []).slice(0, n).map((x) => ({ title: String(x.title || ""), url: String(x.url || ""), snippet: String(x.snippet || "").replace(/\s+/g, " ").slice(0, 400) }));
  return { way: "claude", query: q, results, cost: Number(res.total_cost_usd) || 0 };
}

// The hands' text: short lines a model reads well.
export const searchText = (r) => (r.results.length ? r.results.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}${x.snippet ? "\n   " + x.snippet : ""}`).join("\n") : "nothing found for: " + r.query) + `\n(searched through ${r.way === "ollama" ? "Ollama's web search" : "Claude's web search"})`;
export const pageText = (p) => `${p.title ? p.title + "\n" : ""}${p.url}\n\n${p.text}`;

// Before a local model writes a job, it may look up on the web what the job needs and the repository does not show.
// A few rounds of tool calls through Ollama; the notes go to the writer with the job. "" when nothing was needed.
export async function localResearch(model, p, signal) {
  const tools = [
    { type: "function", function: { name: "web_search", description: "Search the web. Returns titles, addresses and a sentence from each.", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
    { type: "function", function: { name: "web_fetch", description: "Read one web page as text.", parameters: { type: "object", properties: { url: { type: "string" } }, required: ["url"] } } },
  ];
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
