// Delegated job written by a Claude model (claude-*) instead of the local Ollama model.
// One headless Claude Code turn with no tools, on this computer's own Claude login, via kuron's chat().
import { chat } from "./llm.js";

export const REPLY = { type: "object", properties: { files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } }, blocked: { type: "string" } } };

export async function claudeWrite(model, p, signal, options = {}) {
  const {
    system = "",
    ask = chat,
    effort = process.env.KURON_DELEGATE_EFFORT || "medium",
    timeoutMs = Number(process.env.KURON_DELEGATE_CALL_MS || 900000),
    web = false,
  } = options;
  if (signal && signal.aborted) {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    throw err;
  }
  // web: the person let the implementer search; Claude Code's own search and page reading are allowed for this turn
  const r = await ask({ model, system, user: JSON.stringify(p), schema: REPLY, effort, timeoutMs, ...(web ? { web: true } : {}) });
  const reply = r && typeof r.value === "object" && r.value !== null && !Array.isArray(r.value) ? r.value : null;
  const cost = Number(r && r.cost);
  return { reply, tokens: { in: 0, out: 0 }, cost: Number.isFinite(cost) ? cost : 0 };
}
