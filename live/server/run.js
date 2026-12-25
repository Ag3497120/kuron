import { json } from "./session.js";
import { currentUser, windowState, dayOf, caps } from "./auth.js";
import { claimRun, releaseRun, finishRun, reserveBudget, settleBudget, budgetStatus } from "./store.js";
import { buildDesignRequest, reserveMicros, costOf, readDesign } from "./design.js";

export async function design(request, env, deps) {
  if (request.method !== "POST") return json(405, { error: "method" });
  const origin = env.LIVE_ORIGIN || new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) return json(403, { error: "origin" });
  const user = await currentUser(request, env, deps);
  if (!user) return json(401, { error: "signin" });
  const now = deps.now();
  if (!windowState(env, now).open) return json(403, { error: "closed" });
  let idea;
  try {
    const parsed = JSON.parse(await request.text());
    idea = parsed && parsed.idea;
    if (typeof idea !== "string") throw new Error("idea");
    idea = idea.trim();
    if (idea.length < 1 || idea.length > 400) throw new Error("idea");
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(idea)) throw new Error("idea");
  } catch {
    return json(400, { error: "idea" });
  }
  const startedAt = now.toISOString();
  if (!(await claimRun(env.DB, user.id, startedAt))) return json(409, { error: "used" });
  const day = dayOf(now);
  const micros = reserveMicros(env);
  const c = caps(env, await budgetStatus(env.DB, day), day);
  if (!(await reserveBudget(env.DB, { day, micros, dayCapMicros: c.dayCapMicros, totalCapMicros: c.totalCapMicros }))) {
    await releaseRun(env.DB, user.id);
    return json(503, { error: "budget" });
  }
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  const send = (event, data) => {
    writer.write(enc.encode("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n")).catch(() => {});
  };
  const ping = setInterval(() => {
    writer.write(enc.encode(": ping\n\n")).catch(() => {});
  }, 10000);
  const work = (async () => {
    try {
      await send("start", { at: startedAt });
      let message;
      try {
        message = await deps.callModel(buildDesignRequest(idea, env));
      } catch {
        await releaseRun(env.DB, user.id);
        await settleBudget(env.DB, { day, reservedMicros: micros, spentMicros: 0 });
        await send("error", { error: "upstream", retry: true });
        return;
      }
      const cost = costOf(message.usage, env);
      await settleBudget(env.DB, { day, reservedMicros: micros, spentMicros: cost.micros });
      const r = readDesign(message);
      await finishRun(env.DB, user.id, { status: r.design ? "done" : r.error, inputTokens: cost.inputTokens, outputTokens: cost.outputTokens, costMicros: cost.micros, finishedAt: deps.now().toISOString() });
      if (r.design) await send("design", { design: r.design, cost });
      else await send("error", { error: r.error });
    } finally {
      clearInterval(ping);
      await writer.close().catch(() => {});
    }
  })();
  deps.waitUntil(work);
  return new Response(readable, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" } });
}
