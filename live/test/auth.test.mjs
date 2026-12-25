import { test } from "node:test";
import assert from "node:assert/strict";
import { makeD1, SCHEMA } from "./helpers/d1.mjs";
import * as auth from "../server/auth.js";
import { login, callback, me, windowState, currentUser, dayOf, caps } from "../server/auth.js";
import { readSession, signSession } from "../server/session.js";
import { claimRun, reserveBudget } from "../server/store.js";

// The page lives on GitHub Pages (PAGE); this API is a Cloudflare Worker on its own address (API).
const NOW = new Date("2026-12-06T12:00:00Z");
const NOW_S = NOW.getTime() / 1000;
const SECRET = "s".repeat(32);
const START = "2026-12-05T00:00:00Z";
const END = "2026-12-19T00:00:00Z";
const API = "https://api.test";
const PAGE = "https://pages.test/kuron/live/";
const baseEnv = () => ({
  GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "csecret", SESSION_SECRET: SECRET, LIVE_ORIGIN: "https://pages.test", LIVE_PAGE_URL: PAGE,
  LIVE_START: START, LIVE_END: END, GITHUB_OAUTH_BASE: "https://gh.test", GITHUB_API_BASE: "https://api.gh.test", DB: makeD1(SCHEMA),
});
function fakeGitHub({ token = { access_token: "tok" }, user = { id: 99, login: "octo", created_at: "2020-01-01T00:00:00Z" }, tokenStatus = 200, userStatus = 200, throws = false } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (throws) throw new Error("network down");
    const reply = (body, status) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (String(url) === "https://gh.test/login/oauth/access_token") return reply(token, tokenStatus);
    if (String(url) === "https://api.gh.test/user") return reply(user, userStatus);
    return new Response("not found", { status: 404 });
  };
  return { fetch, calls };
}
const deps = (gh = fakeGitHub()) => ({ fetch: gh.fetch, now: () => NOW });
const req = (path, { cookies, authorization, base = API } = {}) =>
  new Request(base + path, { headers: { ...(cookies ? { cookie: cookies } : {}), ...(authorization ? { authorization } : {}) } });
const back = (path, cookies = "kl_state=abc") => req(path, { cookies });
const CLEAR_STATE = "kl_state=; Max-Age=0; Path=/api/live; HttpOnly; Secure; SameSite=Lax";
const session = (id = 99, login = "octo", exp = NOW_S + 3600) => signSession({ id, login, exp }, SECRET);

test("the window, the day and the caps", () => {
  assert.deepEqual(windowState({ LIVE_START: START, LIVE_END: END }, NOW), { open: true, start: START, end: END });
  assert.equal(windowState({ LIVE_START: START, LIVE_END: END }, new Date(START)).open, true);
  assert.equal(windowState({ LIVE_START: START, LIVE_END: END }, new Date(END)).open, false);
  assert.equal(windowState({ LIVE_START: START, LIVE_END: END }, new Date("2026-12-04T23:59:59Z")).open, false);
  assert.deepEqual(windowState({}, NOW), { open: false, start: null, end: null });
  assert.equal(windowState({ LIVE_START: "soon", LIVE_END: END }, NOW).open, false);
  assert.equal(dayOf(NOW), "2026-12-06");
  assert.equal(dayOf(new Date("2026-12-06T23:59:59Z")), "2026-12-06");
  assert.deepEqual(caps({}), { dayCapMicros: 5000000, totalCapMicros: 20000000 });
  assert.deepEqual(caps({ LIVE_DAILY_USD: "1.5", LIVE_BUDGET_USD: "10" }), { dayCapMicros: 1500000, totalCapMicros: 10000000 });
});

test("caps with LIVE_DAILY_USD auto: what is left before today, over the days left (UTC, today included)", () => {
  // the try site's 11 days: $200 until the end of 12-16 in Japan (15:00 UTC), so 12 UTC days from 12-05
  const env = { LIVE_DAILY_USD: "auto", LIVE_BUDGET_USD: "200", LIVE_END: "2026-12-16T15:00:00Z" };
  const st = (before = 0, today = 0, reservedBefore = 0) => ({ totalSpent: before + today, totalReserved: reservedBefore, daySpent: today, dayReserved: 0 });
  assert.deepEqual(caps(env, st(), "2026-12-05"), { dayCapMicros: Math.floor(200e6 / 12), totalCapMicros: 200e6 });
  assert.equal(caps(env, st(0, 9e6), "2026-12-05").dayCapMicros, Math.floor(200e6 / 12), "today's own spending does not move today's cap");
  assert.equal(caps(env, st(2e6), "2026-12-06").dayCapMicros, Math.floor(198e6 / 11), "a quiet day's share moves to the days after it");
  assert.equal(caps(env, st(2e6, 0, 1e6), "2026-12-06").dayCapMicros, Math.floor(197e6 / 11), "money still held from an earlier day counts as used");
  assert.equal(caps(env, st(150e6), "2026-12-16").dayCapMicros, 50e6, "the last day may use all that is left");
  assert.equal(caps(env, st(201e6), "2026-12-16").dayCapMicros, 0);
  assert.equal(caps(env, st(), "2026-12-17").dayCapMicros, 0, "after the end");
  assert.equal(caps(env, null, "2026-12-06").dayCapMicros, 0, "auto without the ledger's state is closed, never open-ended");
  assert.equal(caps({ ...env, LIVE_END: "later" }, st(), "2026-12-06").dayCapMicros, 0);
  assert.equal(caps({ ...env, LIVE_DAILY_USD: " AUTO " }, st(), "2026-12-06").dayCapMicros, Math.floor(200e6 / 11));
});

test("login sends the visitor to GitHub with a state cookie and no scope; GitHub comes back to this API's own address", async () => {
  const r = await login(req("/api/live/login"), baseEnv(), deps());
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get("location"));
  assert.equal(loc.origin + loc.pathname, "https://gh.test/login/oauth/authorize");
  assert.equal(loc.searchParams.get("client_id"), "cid");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://api.test/api/live/callback");
  assert.equal(loc.searchParams.get("allow_signup"), "false");
  assert.equal(loc.searchParams.get("scope"), null);
  const state = loc.searchParams.get("state");
  assert.match(state, /^[0-9a-f]{32}$/);
  assert.deepEqual(r.headers.getSetCookie(), [`kl_state=${state}; Max-Age=600; Path=/api/live; HttpOnly; Secure; SameSite=Lax`]);
  const other = await login(req("/api/live/login", { base: "https://other.test" }), baseEnv(), deps());
  assert.equal(new URL(other.headers.get("location")).searchParams.get("redirect_uri"), "https://other.test/api/live/callback");
});

test("login without a client id or a page address says so", async () => {
  for (const missing of ["GITHUB_CLIENT_ID", "LIVE_PAGE_URL"]) {
    const env = baseEnv();
    delete env[missing];
    const r = await login(req("/api/live/login"), env, deps());
    assert.equal(r.status, 503, missing);
    assert.deepEqual(await r.json(), { error: "not-configured" });
  }
});

test("callback: GitHub says who it is, and the page gets a day-long token in the address fragment, not a cookie", async () => {
  const gh = fakeGitHub();
  const r = await callback(back("/api/live/callback?code=c0de&state=abc"), baseEnv(), deps(gh));
  assert.equal(r.status, 302);
  const loc = r.headers.get("location");
  assert.ok(loc.startsWith(PAGE + "#s="), loc);
  const token = loc.slice((PAGE + "#s=").length);
  assert.match(token, /^[A-Za-z0-9_.-]+$/);
  assert.deepEqual(await readSession(token, SECRET, NOW_S), { id: 99, login: "octo", exp: NOW_S + 86400 });
  assert.deepEqual(r.headers.getSetCookie(), [CLEAR_STATE]);
  assert.equal(gh.calls.length, 2);
  const [t, u] = gh.calls;
  assert.equal(t.url, "https://gh.test/login/oauth/access_token");
  assert.equal(t.init.method, "POST");
  assert.deepEqual(JSON.parse(t.init.body), { client_id: "cid", client_secret: "csecret", code: "c0de", redirect_uri: "https://api.test/api/live/callback" });
  assert.equal(new Headers(t.init.headers).get("accept"), "application/json");
  assert.equal(u.url, "https://api.gh.test/user");
  const uh = new Headers(u.init.headers);
  assert.equal(uh.get("authorization"), "Bearer tok");
  assert.ok(uh.get("user-agent"));
});

test("callback refuses a wrong or missing state before calling GitHub", async () => {
  for (const [path, cookies] of [["/api/live/callback?code=c&state=abc", "kl_state=xyz"], ["/api/live/callback?code=c&state=abc", null], ["/api/live/callback?code=c", "kl_state=abc"]]) {
    const gh = fakeGitHub();
    const r = await callback(req(path, { cookies }), baseEnv(), deps(gh));
    assert.equal(r.headers.get("location"), PAGE + "?e=state", path + " " + cookies);
    assert.deepEqual(r.headers.getSetCookie(), [CLEAR_STATE]);
    assert.equal(gh.calls.length, 0);
  }
});

test("callback when the visitor said no on GitHub", async () => {
  const gh = fakeGitHub();
  const r = await callback(back("/api/live/callback?error=access_denied&state=abc"), baseEnv(), deps(gh));
  assert.equal(r.headers.get("location"), PAGE + "?e=denied");
  assert.deepEqual(r.headers.getSetCookie(), [CLEAR_STATE]);
  assert.equal(gh.calls.length, 0);
});

test("callback when GitHub fails in any way", async () => {
  const cases = [{ token: { error: "bad_verification_code" } }, { tokenStatus: 500 }, { userStatus: 401 }, { throws: true }, { user: { login: "octo", created_at: "2020-01-01T00:00:00Z" } }, { user: { id: 5, login: "octo", created_at: "a while ago" } }];
  for (const c of cases) {
    const r = await callback(back("/api/live/callback?code=c&state=abc"), baseEnv(), deps(fakeGitHub(c)));
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), PAGE + "?e=github", JSON.stringify(c));
    assert.deepEqual(r.headers.getSetCookie(), [CLEAR_STATE]);
  }
});

test("callback turns away accounts younger than the minimum", async () => {
  const young = { id: 7, login: "new", created_at: "2026-11-30T00:00:00Z" };
  const r = await callback(back("/api/live/callback?code=c&state=abc"), baseEnv(), deps(fakeGitHub({ user: young })));
  assert.equal(r.headers.get("location"), PAGE + "?e=new-account");
  assert.deepEqual(r.headers.getSetCookie(), [CLEAR_STATE]);
  const env = { ...baseEnv(), LIVE_MIN_ACCOUNT_DAYS: "0" };
  const ok = await callback(back("/api/live/callback?code=c&state=abc"), env, deps(fakeGitHub({ user: young })));
  assert.ok(ok.headers.get("location").startsWith(PAGE + "#s="));
  const env5 = { ...baseEnv(), LIVE_MIN_ACCOUNT_DAYS: "5" };
  assert.ok((await callback(back("/api/live/callback?code=c&state=abc"), env5, deps(fakeGitHub({ user: young })))).headers.get("location").startsWith(PAGE + "#s="));
});

test("callback without the secrets or the page address does nothing", async () => {
  const env = baseEnv();
  delete env.SESSION_SECRET;
  const gh = fakeGitHub();
  const r = await callback(back("/api/live/callback?code=c&state=abc"), env, deps(gh));
  assert.equal(r.headers.get("location"), PAGE + "?e=not-configured");
  assert.equal(gh.calls.length, 0);
  const noPage = baseEnv();
  delete noPage.LIVE_PAGE_URL;
  const r2 = await callback(back("/api/live/callback?code=c&state=abc"), noPage, deps(gh));
  assert.equal(r2.status, 503);
  assert.deepEqual(await r2.json(), { error: "not-configured" });
  assert.equal(gh.calls.length, 0);
});

test("the current user comes from a valid Bearer token in the Authorization header only", async () => {
  const env = baseEnv();
  const user = { id: 99, login: "octo", exp: NOW_S + 3600 };
  assert.deepEqual(await currentUser(req("/x", { authorization: "Bearer " + (await session()) }), env, deps()), user);
  assert.deepEqual(await currentUser(req("/x", { authorization: "bearer " + (await session()) }), env, deps()), user);
  assert.equal(await currentUser(req("/x", { authorization: "Bearer " + (await session(99, "octo", NOW_S)) }), env, deps()), null);
  assert.equal(await currentUser(req("/x", { authorization: "Bearer garbage" }), env, deps()), null);
  assert.equal(await currentUser(req("/x", { authorization: "Basic " + (await session()) }), env, deps()), null);
  assert.equal(await currentUser(req("/x", { cookies: "kl_session=" + (await session()) }), env, deps()), null);
  assert.equal(await currentUser(req("/x"), env, deps()), null);
});

test("there is no logout any more: the page forgets its own token", () => {
  assert.equal(auth.logout, undefined);
});

test("me: what the page needs to know", async () => {
  const env = baseEnv();
  let r = await me(req("/api/live/me"), env, deps());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { open: true, start: START, end: END, budget: true, signedIn: false });
  const a = { authorization: "Bearer " + (await session()) };
  assert.deepEqual(await (await me(req("/api/live/me", a), env, deps())).json(), { open: true, start: START, end: END, budget: true, signedIn: true, login: "octo", used: false, status: null });
  await claimRun(env.DB, 99, "2026-12-06T11:00:00Z");
  assert.deepEqual(await (await me(req("/api/live/me", a), env, deps())).json(), { open: true, start: START, end: END, budget: true, signedIn: true, login: "octo", used: true, status: "running" });
});

test("me: closed window and spent budget", async () => {
  const env = { ...baseEnv(), LIVE_END: "2026-12-06T00:00:00Z" };
  assert.equal((await (await me(req("/api/live/me"), env, deps())).json()).open, false);
  const env2 = baseEnv();
  await reserveBudget(env2.DB, { day: "2026-12-06", micros: 4900000, dayCapMicros: 5000000, totalCapMicros: 20000000 });
  assert.equal((await (await me(req("/api/live/me"), env2, deps())).json()).budget, false);
  const env3 = baseEnv();
  await reserveBudget(env3.DB, { day: "2026-12-01", micros: 19900000, dayCapMicros: 20000000, totalCapMicros: 20000000 });
  assert.equal((await (await me(req("/api/live/me"), env3, deps())).json()).budget, false);
});
