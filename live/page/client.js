import { readEvents } from "./sse.js";

const KEY = "kuron.live.session";

export function apiBase(doc) {
  const el = doc && doc.querySelector ? doc.querySelector('meta[name="kuron-live-api"]') : null;
  if (!el) return "";
  const content = el.getAttribute ? el.getAttribute("content") : el.content;
  if (typeof content !== "string") return "";
  return content.trim().replace(/\/+$/, "");
}

export function takeSession(hash, storage) {
  const m = typeof hash === "string" ? hash.match(/^#s=([A-Za-z0-9_.-]+)$/) : null;
  if (!m) return false;
  if (storage) {
    try { storage.setItem(KEY, m[1]); } catch (e) {}
  }
  return true;
}

export function getSession(storage) {
  if (!storage) return null;
  try {
    const v = storage.getItem(KEY);
    return v == null ? null : v;
  } catch (e) {
    return null;
  }
}

export function dropSession(storage) {
  if (!storage) return;
  try { storage.removeItem(KEY); } catch (e) {}
}

export async function getMe({ fetch, api, token }) {
  try {
    const headers = token ? { authorization: "Bearer " + token } : {};
    const r = await fetch(api + "/api/live/me", { headers });
    if (!r.ok) return null;
    const body = await r.json();
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    return body;
  } catch (e) {
    return null;
  }
}

export async function requestDesign({ fetch, api, token, idea }) {
  try {
    const r = await fetch(api + "/api/live/design", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ idea }),
    });
    if (!r.ok) {
      let body = null;
      try { body = await r.json(); } catch (e) { body = null; }
      const code = body && typeof body === "object" && !Array.isArray(body) && typeof body.error === "string" ? body.error : "server";
      return { error: { code, retry: false } };
    }
    for await (const ev of readEvents(r)) {
      if (ev.event === "design") return { data: ev.data };
      if (ev.event === "error") {
        const d = ev.data;
        const code = d && typeof d === "object" && typeof d.error === "string" ? d.error : "other";
        const retry = d && typeof d === "object" && d.retry === true;
        return { error: { code, retry } };
      }
    }
    return { error: { code: "connection", retry: false } };
  } catch (e) {
    return { error: { code: "connection", retry: false } };
  }
}
