import { signSession, readSession, parseCookies, cookie, randomHex, json, redirect } from "./session.js";
import { getRun, budgetStatus } from "./store.js";
import { reserveMicros } from "./design.js";

const CLEAR_STATE = cookie("kl_state", "", { maxAge: 0, path: "/api/live" });

function usd(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function windowState(env, now) {
  const start = Date.parse(env.LIVE_START);
  const end = Date.parse(env.LIVE_END);
  const open = Number.isFinite(start) && Number.isFinite(end) && start <= now.getTime() && now.getTime() < end;
  return { open, start: env.LIVE_START || null, end: env.LIVE_END || null };
}

export function dayOf(now) {
  return now.toISOString().slice(0, 10);
}

export function caps(env) {
  return {
    dayCapMicros: Math.round(usd(env.LIVE_DAILY_USD, 5) * 1e6),
    totalCapMicros: Math.round(usd(env.LIVE_BUDGET_USD, 20) * 1e6),
  };
}

export async function currentUser(request, env, deps) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "");
  if (!m) return null;
  return await readSession(m[1], env.SESSION_SECRET, Math.floor(deps.now().getTime() / 1000));
}

export async function login(request, env, deps) {
  if (!env.GITHUB_CLIENT_ID || !env.LIVE_PAGE_URL) return json(503, { error: "not-configured" });
  const callbackUrl = new URL(request.url).origin + "/api/live/callback";
  const oauthBase = env.GITHUB_OAUTH_BASE || "https://github.com";
  const state = randomHex(16);
  const url = oauthBase + "/login/oauth/authorize?" + new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: callbackUrl,
    state,
    allow_signup: "false",
  });
  return redirect(url, [cookie("kl_state", state, { maxAge: 600, path: "/api/live" })]);
}

export async function callback(request, env, deps) {
  if (!env.LIVE_PAGE_URL) return json(503, { error: "not-configured" });
  const page = env.LIVE_PAGE_URL;
  const callbackUrl = new URL(request.url).origin + "/api/live/callback";
  const oauthBase = env.GITHUB_OAUTH_BASE || "https://github.com";
  const apiBase = env.GITHUB_API_BASE || "https://api.github.com";
  const url = new URL(request.url);
  const cookies = parseCookies(request.headers.get("cookie"));

  if (url.searchParams.get("error")) {
    return redirect(page + "?e=denied", [CLEAR_STATE]);
  }
  const state = url.searchParams.get("state");
  const cookieState = cookies.kl_state;
  if (!state || !cookieState || state !== cookieState) {
    return redirect(page + "?e=state", [CLEAR_STATE]);
  }
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_SECRET) {
    return redirect(page + "?e=not-configured", [CLEAR_STATE]);
  }
  const code = url.searchParams.get("code");
  if (!code) {
    return redirect(page + "?e=github", [CLEAR_STATE]);
  }
  try {
    const r1 = await deps.fetch(oauthBase + "/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "user-agent": "kuron-live" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: callbackUrl }),
    });
    const t = await r1.json();
    if (!r1.ok || typeof t.access_token !== "string" || t.access_token.length === 0) {
      return redirect(page + "?e=github", [CLEAR_STATE]);
    }
    const r2 = await deps.fetch(apiBase + "/user", {
      headers: { authorization: "Bearer " + t.access_token, accept: "application/vnd.github+json", "user-agent": "kuron-live", "x-github-api-version": "2022-11-28" },
    });
    const u = await r2.json();
    if (!r2.ok || !Number.isInteger(u.id) || typeof u.login !== "string" || !Number.isFinite(Date.parse(u.created_at))) {
      return redirect(page + "?e=github", [CLEAR_STATE]);
    }
    const minDaysRaw = Number(env.LIVE_MIN_ACCOUNT_DAYS);
    const minDays = Number.isFinite(minDaysRaw) && minDaysRaw >= 0 ? minDaysRaw : 30;
    if ((deps.now().getTime() - Date.parse(u.created_at)) / 86400000 < minDays) {
      return redirect(page + "?e=new-account", [CLEAR_STATE]);
    }
    const nowSec = Math.floor(deps.now().getTime() / 1000);
    const token = await signSession({ id: u.id, login: u.login, exp: nowSec + 86400 }, env.SESSION_SECRET);
    return redirect(page + "#s=" + token, [CLEAR_STATE]);
  } catch {
    return redirect(page + "?e=github", [CLEAR_STATE]);
  }
}

export async function me(request, env, deps) {
  const now = deps.now();
  const w = windowState(env, now);
  const user = await currentUser(request, env, deps);
  const s = await budgetStatus(env.DB, dayOf(now));
  const c = caps(env);
  const need = reserveMicros(env);
  const budget = s.daySpent + s.dayReserved + need <= c.dayCapMicros && s.totalSpent + s.totalReserved + need <= c.totalCapMicros;
  const body = { open: w.open, start: w.start, end: w.end, budget, signedIn: user !== null };
  if (user !== null) {
    const run = await getRun(env.DB, user.id);
    body.login = user.login;
    body.used = run !== null;
    body.status = run ? run.status : null;
  }
  return json(200, body);
}
