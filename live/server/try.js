// The try site's way to the model (https://ag3497120.github.io/kuron/try/). The page runs kuron in the visitor's browser
// (pages/try/host.js) and asks here for one model call at a time. What the model is told and its tools are written here
// (lib/web-turns.js), never taken from the request, so this address answers only as kuron. The designer's model is
// TRY_DESIGN_MODEL and the presses' TRY_MODEL. First come, first served: each call is reserved against the site's credits
// (LIVE_BUDGET_USD) and the visitor's own loose cap (TRY_USER_USD), both counted from LIVE_START, and settled at what it
// cost. No account: only visitors in a country where Claude is offered are answered (region.js), and the visitor is known
// for the cap only by a hash of their address, which is all that reaches Anthropic (metadata.user_id).
import { json } from "./session.js";
import { windowState, dayOf, caps, sinceOf } from "./auth.js";
import { whereOf, claudeOffered, visitorId } from "./region.js";
import { reserveBudget, budgetStatus, reserveUser, settleUser, userStatus, creditsOut, markCreditsOut, holdCall, endCall, sweepHolds } from "./store.js";
import { WEB_ROLES, WEB_ORIGINS } from "../../lib/web-turns.js";

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
export const TRY_LIMITS = { messages: 80, bytes: 300000 };
const BLOCKS = new Set(["text", "thinking", "redacted_thinking", "tool_use", "tool_result", "image"]);

// US dollars per million tokens, which is micro-dollars per token (https://platform.claude.com/docs/en/about-claude/pricing,
// read 2026-12-27). A cache write (5 minutes) costs 1.25 times the input. A model not listed here is not called: the
// ledger could not say what it costs.
export const PRICES = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5, read: 0.01, over: 100000, long: { in: 0.5, out: 2.5, read: 0.05 } },
  "claude-sonnet-5-6": { in: 2, out: 10, read: 0.1 },
  "claude-opus-5-6": { in: 4, out: 20, read: 0.2 },
  "claude-fable-5-2": { in: 8, out: 40, read: 0.2 },
};
export const modelsOf = (env) => ({ design: env.TRY_DESIGN_MODEL || "claude-opus-5-6", press: env.TRY_MODEL || "claude-haiku-5-5" });
const priceOf = (model, tokensIn) => { const p = PRICES[model]; return p.over && tokensIn > p.over ? p.long : p; };

export function tryCost(usage, model) {
  const inTok = Number(usage?.input_tokens) || 0, cc = Number(usage?.cache_creation_input_tokens) || 0, cr = Number(usage?.cache_read_input_tokens) || 0, out = Number(usage?.output_tokens) || 0;
  const p = priceOf(model, inTok + cc + cr);
  return { inputTokens: inTok + cc + cr, outputTokens: out, micros: Math.ceil(inTok * p.in + cc * p.in * 1.25 + cr * p.read + out * p.out) };
}
// what is held back before the call: every character of the request counted as half a token, as if written to the cache
export function tryReserve(req) {
  const estIn = Math.ceil(JSON.stringify(req).length / 2), p = priceOf(req.model, estIn);
  return Math.ceil(estIn * p.in * 1.25 + req.max_tokens * p.out);
}
export const userCap = (env) => Math.round(num(env.TRY_USER_USD, 20) * 1e6);

// The request as kuron's turns make it, or the reason it is refused. Only the talk comes from the page: the prompt, the
// tools, the model and the sizes are this server's own, whatever the body says.
export function readTryRequest(body, env, userId) {
  if (!body || typeof body !== "object") return { problem: "bad-request" };
  const role = Object.hasOwn(WEB_ROLES, body.role) ? WEB_ROLES[body.role] : null;
  if (!role) return { problem: "bad-request" };
  const msgs = body.messages;
  if (!Array.isArray(msgs) || !msgs.length || msgs.length > TRY_LIMITS.messages) return { problem: "bad-request" };
  const messages = [];
  for (const [i, m] of msgs.entries()) {
    if (!m || m.role !== (i % 2 ? "assistant" : "user")) return { problem: "bad-request" };
    if (typeof m.content === "string") { messages.push({ role: m.role, content: m.content }); continue; }
    if (!Array.isArray(m.content) || !m.content.every((b) => b && BLOCKS.has(b.type))) return { problem: "bad-request" };
    messages.push({ role: m.role, content: m.content.map(({ cache_control, ...b }) => b) });
  }
  const origin = Object.hasOwn(WEB_ORIGINS, body.from) ? "\n" + WEB_ORIGINS[body.from] : "";
  const models = modelsOf(env);
  const req = {
    model: body.role === "chat" ? models.design : models.press,
    max_tokens: role.maxTokens,
    // the prompt and the tools are the same for every visitor, so they are read from the cache; the second mark (the whole
    // request's) moves along the talk, so each round of a turn reads the rounds before it from the cache
    system: [{ type: "text", text: role.system() + origin, cache_control: { type: "ephemeral" } }],
    cache_control: { type: "ephemeral" },
    messages,
    ...(role.tools.length ? { tools: role.tools } : {}),
    output_config: { effort: role.effort },
    metadata: { user_id: userId },
  };
  if (JSON.stringify(messages).length > TRY_LIMITS.bytes) return { problem: "too-large" };
  return { req };
}
async function userHash(id, env) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kuron-try:" + id + ":" + (env.SESSION_SECRET || "")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
// the visitor, or why they are not answered
async function visitor(request, env, deps) {
  const where = whereOf(request, deps);
  if (!claudeOffered(where)) return { problem: "region", where };
  const id = await visitorId(request, env);
  return id === null ? { problem: "region", where } : { id, where };
}

// what is left for everyone: nothing once Anthropic has said that the credits are used up (asked again after half an hour)
const left = (c, s, out) => ({ usd: out ? 0 : Math.max(0, c.totalCapMicros - s.totalSpent - s.totalReserved) / 1e6, of: c.totalCapMicros / 1e6 });
// the least that a first request to the designer holds back; with less than this left, the trial is over
const enough = (env) => { const p = PRICES[modelsOf(env).design]; return p ? 30000 * p.in * 1.25 + WEB_ROLES.chat.maxTokens * p.out : Infinity; };

export async function tryMe(request, env, deps) {
  const now = deps.now(), day = dayOf(now), since = sinceOf(env), w = windowState(env, now), v = await visitor(request, env, deps);
  await sweepHolds(env.DB, now);
  const s = await budgetStatus(env.DB, day, since), c = caps(env, s, day), need = enough(env), out = await creditsOut(env.DB, now);
  const site = !out && s.daySpent + s.dayReserved + need <= c.dayCapMicros && s.totalSpent + s.totalReserved + need <= c.totalCapMicros;
  const body = { open: w.open, start: w.start, end: w.end, budget: site, allowed: !v.problem, country: v.where.country, models: modelsOf(env), left: left(c, s, out) };
  if (!site) body.why = "budget";
  if (!v.problem) {
    const u = await userStatus(env.DB, v.id, since), cap = userCap(env);
    body.mine = { spent: u.spent / 1e6, of: cap / 1e6 };
    if (site && u.spent + u.reserved + need > cap) { body.budget = false; body.why = "user-budget"; }
  }
  return json(200, body);
}

export async function tryMessages(request, env, deps) {
  const v = await visitor(request, env, deps);
  if (v.problem) return json(403, { error: "region" });
  const now = deps.now(), day = dayOf(now), since = sinceOf(env);
  if (!windowState(env, now).open) return json(403, { error: "closed" });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "bad-request" }); }
  const { req, problem } = readTryRequest(body, env, await userHash(v.id, env));
  if (problem) return json(problem === "too-large" ? 413 : 400, { error: problem });
  if (!PRICES[req.model]) return json(503, { error: "not-configured" });
  if (await creditsOut(env.DB, now)) return json(429, { error: "budget" });
  await sweepHolds(env.DB, now);
  const micros = tryReserve(req), c = caps(env, await budgetStatus(env.DB, day, since), day);
  if (!(await reserveUser(env.DB, { ghId: v.id, day, since, micros, capMicros: userCap(env) }))) return json(429, { error: "user-budget" });
  if (!(await reserveBudget(env.DB, { day, since, micros, dayCapMicros: c.dayCapMicros, totalCapMicros: c.totalCapMicros }))) {
    await settleUser(env.DB, { ghId: v.id, day, reservedMicros: micros, spentMicros: 0 });
    return json(429, { error: "budget" });
  }
  const id = crypto.randomUUID();
  await holdCall(env.DB, { id, ghId: v.id, day, micros, now });
  // kept going for a while when the visitor leaves in the middle, so the call is settled at what it cost
  const work = call(req, { id, ghId: v.id, day, since, micros, now, cap: c }, env, deps);
  deps.waitUntil(work.catch(() => {}));
  return work;
}

async function call(req, { id, ghId, day, since, micros, now, cap }, env, deps) {
  let message = null, spent = 0, failed = null;
  try {
    message = await deps.callModel(req);
    spent = tryCost(message?.usage, req.model).micros;
  } catch (e) {
    message = null;
    failed = e;
  } finally {
    await endCall(env.DB, { id, ghId, day, micros, spentMicros: spent });
  }
  if (!message) {
    // the ledger here can be ahead of or behind the real balance (other work may share the credits): Anthropic's word ends it
    if (/credit balance is too low/i.test(String(failed?.message || ""))) { await markCreditsOut(env.DB, now); return json(429, { error: "budget" }); }
    if (failed?.status === 429 || failed?.status === 529) return json(503, { error: "busy" });
    return json(502, { error: "model" });
  }
  const s = await budgetStatus(env.DB, day, since);
  return json(200, { content: message.stop_reason === "refusal" ? [] : message.content, stop_reason: message.stop_reason, usage: message.usage, cost: spent / 1e6, left: left(cap, s, false) });
}
