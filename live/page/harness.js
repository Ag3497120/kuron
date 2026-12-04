import { buildDoc } from "./assemble.js";

const COLLECT = 'window.__kuronErrors = []; window.addEventListener("error", function (e) { window.__kuronErrors.push(String(e.message || e.error || "error")); });';

function frameRunner(data) {
  function stable(v) {
    return JSON.stringify(v, function (key, value) {
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        const copy = {};
        for (const k of Object.keys(value).sort()) copy[k] = value[k];
        return copy;
      }
      return value;
    });
  }
  function show(v) {
    if (v === undefined) return "undefined";
    if (typeof v === "number") return String(v);
    return stable(v);
  }
  function eq(actual, expected) {
    if (stable(actual) !== stable(expected)) throw new Error("expected " + show(expected) + ", got " + show(actual));
  }
  function ok(v) {
    if (!v) throw new Error("expected a true value, got " + show(v));
  }
  function $(selector) {
    const el = document.querySelector(selector);
    if (!el) throw new Error("no element matches " + selector);
    return el;
  }
  function $$(selector) {
    return Array.from(document.querySelectorAll(selector));
  }
  function click(selector) {
    $(selector).click();
  }
  function type(selector, text) {
    const el = $(selector);
    el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function text(selector) {
    return $(selector).textContent.trim();
  }
  const result = { kuron: "check", token: data.token, ok: true, message: "", errors: [] };
  try {
    new Function("eq", "ok", "$", "$$", "click", "type", "text", data.check)(eq, ok, $, $$, click, type, text);
  } catch (e) {
    result.ok = false;
    result.message = (e !== null && typeof e === "object" && "message" in e) ? String(e.message) : String(e);
  }
  result.errors = window.__kuronErrors.slice();
    parent.postMessage(result, "*");
}

export function checksDoc({ page, functions, check, token }) {
  const data = JSON.stringify({ check, token }).replace(/</g, "\\u003c");
  const RUN = "(" + String(frameRunner) + ")(" + data + ");";
  return buildDoc({ page, scripts: [COLLECT, ...functions, RUN] });
  }

export async function runChecks({ page, functions, checks, timeoutMs = 4000, host = globalThis, makeToken }) {
  if (!makeToken) {
    makeToken = () => {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    };
  }
  for (let i = 0; i < checks.length; i++) {
    const token = makeToken();
    const frame = host.document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.style.display = "none";
    frame.srcdoc = checksDoc({ page, functions, check: checks[i], token });
    const result = await new Promise((resolve) => {
      const onMessage = (e) => {
        if (e.source !== frame.contentWindow) return;
        const d = e.data;
        if (!d || typeof d !== "object" || d.kuron !== "check" || d.token !== token) return;
        clearTimeout(timer);
        host.removeEventListener("message", onMessage);
        frame.remove();
        resolve({ kind: "answer", data: d });
      };
      const timer = setTimeout(() => {
        host.removeEventListener("message", onMessage);
        frame.remove();
        resolve({ kind: "timeout" });
      }, timeoutMs);
      host.addEventListener("message", onMessage);
      host.document.body.append(frame);
    });
    if (result.kind === "timeout") {
      return { ok: false, message: "check " + (i + 1) + " did not finish within " + (timeoutMs / 1000) + " s" };
    }
    const d = result.data;
    if (Array.isArray(d.errors) && d.errors.length > 0) {
      return { ok: false, message: "check " + (i + 1) + ": the page reported an error: " + d.errors[0] };
    }
    if (d.ok === false) {
      return { ok: false, message: "check " + (i + 1) + " failed: " + d.message };
    }
  }
  return { ok: true };
}
