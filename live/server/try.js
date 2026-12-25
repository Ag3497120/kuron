// The try site's way to the model (https://ag3497120.github.io/kuron/try/). The page runs kuron in the visitor's browser
// (pages/try/host.js) and asks here for one model call at a time. Only Claude Haiku 5.5 (TRY_MODEL), only what kuron's
// turns send (a system prompt, the messages, kuron's hands as tools), bounded in size. Each call is reserved against the
// visitor's own daily cap (try_usage) and the site's daily and total caps (the live trial's ledger), and settled at what
// it cost. No account: only visitors in a country where Claude is offered are answered (region.js), and the visitor is
// known for the cap only by a hash of their address, which is all that reaches Anthropic (metadata.user_id).
import { json } from "./session.js";
import { windowState, dayOf, caps } from "./auth.js";
import { whereOf, claudeOffered, visitorId } from "./region.js";
import { reserveBudget, settleBudget, budgetStatus, reserveUser, settleUser, userStatus } from "./store.js";

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
export const TRY_LIMITS = { system: 40000, messages: 80, bytes: 300000, tools: 40, chatTokens: 12000, eventTokens: 4000 };
const NAME = /^[a-z_][a-z0-9_]{0,63}$/;

// micro-dollars per token = US dollars per million tokens; Haiku 5.5 bills a prompt over 100K tokens at its long rate
export function tryCost(usage, env) {
  const inTok = Number(usage?.input_tokens) || 0, cc = Number(usage?.cache_creation_input_tokens) || 0, cr = Number(usage?.cache_read_input_tokens) || 0, out = Number(usage?.output_tokens) || 0;
  const long = inTok + cc + cr > 100000;
  const pin = long ? num(env.TRY_PRICE_IN_LONG, 0.5) : num(env.TRY_PRICE_IN, 0.1), pout = long ? num(env.TRY_PRICE_OUT_LONG, 2.5) : num(env.TRY_PRICE_OUT, 0.5);
  return { inputTokens: inTok + cc + cr, outputTokens: out, micros: Math.ceil(inTok * pin + cc * pin * 1.25 + cr * pin * 0.1 + out * pout) };
}
// what is held back before the call: every character of the request counted as half a token, at the long rate if large
export function tryReserve(req, env) {
  const estIn = Math.ceil(JSON.stringify(req).length / 2), long = estIn > 100000;
  return Math.ceil(estIn * (long ? num(env.TRY_PRICE_IN_LONG, 0.5) : num(env.TRY_PRICE_IN, 0.1)) + req.max_tokens * (long ? num(env.TRY_PRICE_OUT_LONG, 2.5) : num(env.TRY_PRICE_OUT, 0.5)));
}
export const userCap = (env) => Math.round(num(env.TRY_USER_DAILY_USD, 0.5) * 1e6);

// The request as kuron's turns make it, or the reason it is refused. Anything else in the body is ignored.
export function readTryRequest(body, env, userId) {
  if (!body || typeof body !== "object") return { problem: "bad-request" };
  const role = body.role === "event" ? "event" : body.role === "chat" ? "chat" : null;
  if (!role || typeof body.system !== "string" || body.system.length > TRY_LIMITS.system) return { problem: "bad-request" };
  const msgs = body.messages;
  if (!Array.isArray(msgs) || !msgs.length || msgs.length > TRY_LIMITS.messages) return { problem: "bad-request" };
  for (const [i, m] of msgs.entries()) {
    if (!m || (m.role !== (i % 2 ? "assistant" : "user")) || !(typeof m.content === "string" || Array.isArray(m.content))) return { problem: "bad-request" };
  }
  const tools = Array.isArray(body.tools) ? body.tools : [];
  if (tools.length > TRY_LIMITS.tools || !tools.every((t) => t && NAME.test(t.name) && typeof t.description === "string" && t.input_schema && typeof t.input_schema === "object")) return { problem: "bad-request" };
  const cap = role === "event" ? TRY_LIMITS.eventTokens : TRY_LIMITS.chatTokens;
  const req = {
    model: env.TRY_MODEL || "claude-haiku-5-5",
    max_tokens: Math.max(256, Math.min(cap, Math.floor(Number(body.max_tokens) || cap))),
    system: body.system,
    messages: msgs.map((m) => ({ role: m.role, content: m.content })),
    ...(tools.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })) } : {}),
    output_config: { effort: body.effort === "low" ? "low" : "medium" },
    metadata: { user_id: userId },
  };
  if (JSON.stringify(req).length > TRY_LIMITS.bytes) return { problem: "too-large" };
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

export async function tryMe(request, env, deps) {
  const now = deps.now(), day = dayOf(now), w = windowState(env, now), v = await visitor(request, env, deps);
  const s = await budgetStatus(env.DB, day), c = caps(env, s, day), need = num(env.TRY_HINT_MICROS, 20000);
  const site = s.daySpent + s.dayReserved + need <= c.dayCapMicros && s.totalSpent + s.totalReserved + need <= c.totalCapMicros;
  const body = { open: w.open, start: w.start, end: w.end, budget: site, allowed: !v.problem, country: v.where.country, model: env.TRY_MODEL || "claude-haiku-5-5" };
  if (!v.problem) {
    const u = await userStatus(env.DB, v.id, day);
    body.spentToday = u.spent / 1e6;
    body.capToday = userCap(env) / 1e6;
    body.budget = site && u.spent + u.reserved + need <= userCap(env);
  }
  return json(200, body);
}

export async function tryMessages(request, env, deps) {
  const v = await visitor(request, env, deps);
  if (v.problem) return json(403, { error: "region" });
  const now = deps.now(), day = dayOf(now);
  if (!windowState(env, now).open) return json(403, { error: "closed" });
  let body;
  try { body = await request.json(); } catch { return json(400, { error: "bad-request" }); }
  const { req, problem } = readTryRequest(body, env, await userHash(v.id, env));
  if (problem) return json(problem === "too-large" ? 413 : 400, { error: problem });
  const micros = tryReserve(req, env), c = caps(env, await budgetStatus(env.DB, day), day);
  if (!(await reserveUser(env.DB, { ghId: v.id, day, micros, capMicros: userCap(env) }))) return json(429, { error: "user-budget" });
  if (!(await reserveBudget(env.DB, { day, micros, dayCapMicros: c.dayCapMicros, totalCapMicros: c.totalCapMicros }))) {
    await settleUser(env.DB, { ghId: v.id, day, reservedMicros: micros, spentMicros: 0 });
    return json(429, { error: "budget" });
  }
  let message = null, spent = 0;
  try {
    message = await deps.callModel(req);
    spent = tryCost(message?.usage, env).micros;
  } catch {
    message = null;
  } finally {
    await settleBudget(env.DB, { day, reservedMicros: micros, spentMicros: spent });
    await settleUser(env.DB, { ghId: v.id, day, reservedMicros: micros, spentMicros: spent });
  }
  if (!message) return json(502, { error: "model" });
  return json(200, { content: message.stop_reason === "refusal" ? [] : message.content, stop_reason: message.stop_reason, usage: message.usage, cost: spent / 1e6 });
}
