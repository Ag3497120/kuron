export function screenFor({ nano, me }) {
  if (nano !== "available" && nano !== "downloadable" && nano !== "downloading") return "unsupported";
  if (me === null || me === undefined) return "server";
  if (me.signedIn === true && me.used === true) return "used";
  if (me.open !== true) return "closed";
  if (me.budget !== true) return "budget";
  if (nano !== "available") return "model";
  if (me.signedIn !== true) return "signin";
  return "compose";
}

export function statusText(event) {
  if (!event) return "";
  if (event.type === "attempt") return "writing, try " + event.attempt;
  if (event.type === "failed") {
    let message = String(event.message ?? "");
    if (message.length > 140) message = message.slice(0, 140) + "…";
    return "try " + event.attempt + " failed: " + message;
  }
  if (event.type === "passed") return "passed on try " + event.attempt + " · " + event.lines + (event.lines === 1 ? " line" : " lines");
  if (event.type === "skipped") return "skipped: no try passed its checks";
  return "";
}

export function statsText(result, design) {
  const n = design.tickets.length;
  return result.passed.length + " of " + n + (n === 1 ? " function passed its checks" : " functions passed their checks") + " · " + result.lines + (result.lines === 1 ? " line" : " lines") + " written by Gemini Nano on this computer";
}

export function costText(cost) {
  if (cost === null || cost === undefined) return "";
  return "Sonnet 5.5 designed it once: " + cost.inputTokens.toLocaleString("en-US") + " input and " + cost.outputTokens.toLocaleString("en-US") + " output tokens, about $" + (cost.micros / 1e6).toFixed(3);
}

export function windowText(me) {
  const when = (iso) => {
    if (!iso) return "?";
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "?";
    return new Date(t).toISOString().slice(0, 16).replace("T", " ");
  };
  return "The trial runs from " + when(me.start) + " to " + when(me.end) + " (UTC).";
}

export function fileName(title) {
  const slug = String(title).normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return (slug || "kuron-app") + ".html";
}

export function loadDesign(storage) {
  try {
    if (!storage) return null;
    const raw = storage.getItem("kuron.live.design");
    if (raw === null || raw === undefined) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const d = parsed.design;
    if (!d || typeof d !== "object" || Array.isArray(d)) return null;
    if (typeof d.page !== "string") return null;
    if (!Array.isArray(d.tickets) || d.tickets.length === 0) return null;
    if (typeof d.start !== "string") return null;
    return parsed;
  } catch (e) {
    return null;
  }
}

export function saveDesign(storage, data) {
  try {
    if (!storage) return false;
    storage.setItem("kuron.live.design", JSON.stringify(data));
    return true;
  } catch (e) {
    return false;
  }
}
