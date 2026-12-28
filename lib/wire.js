// What every way to a model shares, whichever file holds that way: who hears its signs of life, how a call is stopped, how
// a reply is read. It imports nothing of kuron, so that a module (lib/addons.js) and the core can both stand on it.
import { AsyncLocalStorage } from "node:async_hooks";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

// Whoever starts a model's work can hear the signs of life it gives: heard.run((line) => …, work) hears every line that a
// claude, a codex, a local model or a check prints during that work, whichever function calls it. Nobody listening, nothing changes.
export const heard = new AsyncLocalStorage();

// The address of the Ollama of this Mac and the room its models are given. (The developer's tools ask it too: lib/build,
// lib/modules/practice.js and extend.js, lib/models.js.)
export const HOST = process.env.KURON_OLLAMA || "http://localhost:11434";
export const NUM_CTX = +(process.env.KURON_NUM_CTX || 16384);

// What a call that was stopped on request (signal, the caller's own stop) rejects with, whoever's the model is; callers
// tell it from a failure by its name.
export const stopped = () => Object.assign(new Error("stopped"), { name: "AbortError" });
// A wait that a stop cuts short; whoever waits looks at the signal next.
export const pause = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener("abort", () => { clearTimeout(t); r() }, { once: true }) });

// The tolerant JSON reading used when a provider is simply asked for JSON: the whole reply, a fenced block, or {…}.
export function readJson(text) {
  const s = String(text || "").trim();
  for (const c of [s, (/```(?:json)?\s*([\s\S]*?)```/.exec(s) || [])[1], s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)]) { if (!c) continue; try { return JSON.parse(c) } catch { } }
  return null;
}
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
