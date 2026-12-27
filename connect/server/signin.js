// Who may come in. The connector (Claude) and the stage pages both sign in with GitHub, and only the GitHub accounts named
// in ALLOWED_GITHUB_IDS get in: with the list empty, nobody does. The OAuth side Claude sees (tokens, PKCE, consent) is
// Cloudflare's @cloudflare/workers-oauth-provider; this file is the consent page and the GitHub step between them.
import { AuthorizationError, CimdFetchError, authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { signSession, readSession, parseCookies, cookie, randomHex } from "../../live/server/session.js";

const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const DAY = 86400;
export const isAllowed = (env, id) => Number.isInteger(id) && String(env.ALLOWED_GITHUB_IDS || "").split(/[\s,]+/).filter(Boolean).includes(String(id));
// where a sign-in may send its code: Claude's own address, and any added in ALLOWED_REDIRECTS
const redirectAllowed = (env, uri) => [CLAUDE, ...String(env.ALLOWED_REDIRECTS || "").split(/[\s,]+/).filter(Boolean)].includes(uri);

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function page(status, title, body, headers = new Headers()) {
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  return new Response(`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 20px;color:#17232c;background:#f6f8f9}button,a.b{font:inherit;padding:10px 18px;border-radius:8px;border:1px solid #124f49;background:#124f49;color:#fff;text-decoration:none;cursor:pointer}button.no{background:#fff;color:#124f49}li a{color:#124f49}</style><h1>${esc(title)}</h1>${body}`, { status, headers });
}
const goTo = (location, headers = new Headers()) => { headers.set("location", location); headers.set("cache-control", "no-store"); return new Response(null, { status: 302, headers }); };

const githubUrl = (env, origin, path, state) => (env.GITHUB_OAUTH_BASE || "https://github.com") + "/login/oauth/authorize?" + new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: origin + path, state, allow_signup: "false" });
// GitHub's answer to who signed in. The GitHub token is used for this one question and not kept.
async function githubUser(env, origin, path, code) {
  const r1 = await fetch((env.GITHUB_OAUTH_BASE || "https://github.com") + "/login/oauth/access_token", {
    method: "POST", headers: { accept: "application/json", "content-type": "application/json", "user-agent": "kuron-connect" },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: origin + path }) });
  const t = await r1.json();
  if (!r1.ok || typeof t.access_token !== "string" || !t.access_token) throw Error("GitHub gave no token");
  const r2 = await fetch((env.GITHUB_API_BASE || "https://api.github.com") + "/user", { headers: { authorization: "Bearer " + t.access_token, accept: "application/vnd.github+json", "user-agent": "kuron-connect", "x-github-api-version": "2022-11-28" } });
  const u = await r2.json();
  if (!r2.ok || !Number.isInteger(u.id)) throw Error("GitHub did not say who signed in");
  return { id: u.id, login: String(u.login || "") };
}
const notAllowed = (user, headers) => page(403, "この kuron には入れません", `<p>GitHub の ${esc(user.login)}（番号 ${user.id}）は、入れる人の一覧にありません。ご自分の kuron なら、この番号を <code>ALLOWED_GITHUB_IDS</code> に入れてください。</p>`, headers);

/* ---------- Claude signs in: consent, GitHub, back to Claude ---------- */
export async function authorize(request, env) {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "POST") {
      const form = await request.formData(), handle = String(form.get("handle"));
      if (form.get("decision") !== "approve") { const denied = await oauth.denyConsent(request, handle); return new Response(null, { status: 302, headers: denied.headers }); }
      const approved = await oauth.approveConsent(request, handle);
      const { state, headers } = await oauth.beginUpstream(approved.request, { headers: approved.headers });
      return goTo(githubUrl(env, new URL(request.url).origin, "/callback", state), headers);
    }
    const asked = await oauth.parseAuthRequest(request);
    if (!redirectAllowed(env, asked.redirectUri)) return page(400, "つなげません", "<p>この接続先は許可されていません。</p>");
    const d = await oauth.describeConsent(asked), consent = await oauth.beginConsent(asked);
    // no form-action in the page's policy: the form's answer goes on to GitHub, and a browser would stop it there
    return page(200, `${d.clientName} を kuron につなぎますか`, `<p>${d.clientDomain ? `<b>${esc(d.clientDomain)}</b> のアプリです。` : "このアプリの名前は確かめられていません。"}つなぐと、<b>${esc(d.redirectHost)}</b> が、あなたの舞台を読み、作り、変えられるようになります。</p><p>次に GitHub でサインインします。</p><form method="post"><input type="hidden" name="handle" value="${esc(consent.handle)}"><button name="decision" value="approve">つなぐ</button> <button class="no" name="decision" value="deny">やめる</button></form>`, consent.headers);
  } catch (e) { return signInProblem(e); }
}
export async function callback(request, env) {
  const oauth = env.OAUTH_PROVIDER, url = new URL(request.url);
  try {
    const { request: asked, headers } = await oauth.finishUpstream(request);
    if (url.searchParams.get("error") || !url.searchParams.get("code")) return goTo(authorizationErrorRedirect(asked, "access_denied"), headers);
    const user = await githubUser(env, url.origin, "/callback", url.searchParams.get("code"));
    if (!isAllowed(env, user.id)) return notAllowed(user, headers);
    const { redirectTo } = await oauth.completeAuthorization({ request: asked, userId: String(user.id), metadata: {}, scope: ["kuron"], props: { id: user.id } });
    return goTo(redirectTo, headers);
  } catch (e) { return signInProblem(e); }
}
function signInProblem(e) {
  if (e instanceof AuthorizationError && e.redirectTo) return goTo(e.redirectTo);
  if (e instanceof AuthorizationError || e instanceof CimdFetchError) return page(400, "つなげませんでした", "<p>時間が切れたか、別のブラウザで開かれました。Claude の画面からもう一度つないでください。</p>");
  console.error("sign-in", e);
  return page(502, "サインインできませんでした", "<p>GitHub とのやりとりに失敗しました。少しおいて、もう一度試してください。</p>");
}

/* ---------- the person opens a stage's page in a browser ---------- */
const SEEN = "__Host-kuron", STATE = "__Host-kuron-state";
export async function viewer(request, env) {
  const s = await readSession(parseCookies(request.headers.get("cookie"))[SEEN], env.SESSION_SECRET, Math.floor(Date.now() / 1000));
  return s && s.for === "view" && isAllowed(env, s.id) ? s : null;
}
export async function viewLogin(request, env, to) {
  const state = await signSession({ nonce: randomHex(16), to, exp: Math.floor(Date.now() / 1000) + 600 }, env.SESSION_SECRET);
  return goTo(githubUrl(env, new URL(request.url).origin, "/callback/view", state), new Headers({ "set-cookie": cookie(STATE, state, { maxAge: 600 }) }));
}
export async function viewCallback(request, env) {
  const url = new URL(request.url), state = url.searchParams.get("state"), nowSec = Math.floor(Date.now() / 1000);
  const kept = await readSession(state, env.SESSION_SECRET, nowSec);
  if (!kept || state !== parseCookies(request.headers.get("cookie"))[STATE] || !url.searchParams.get("code")) return page(400, "サインインできませんでした", "<p>もう一度、舞台のリンクを開いてください。</p>");
  try {
    const user = await githubUser(env, url.origin, "/callback/view", url.searchParams.get("code"));
    if (!isAllowed(env, user.id)) return notAllowed(user);
    const headers = new Headers();
    headers.append("set-cookie", cookie(SEEN, await signSession({ for: "view", id: user.id, exp: nowSec + 7 * DAY }, env.SESSION_SECRET), { maxAge: 7 * DAY }));
    headers.append("set-cookie", cookie(STATE, "", { maxAge: 0 }));
    return goTo(url.origin + (/^\/(s\/[0-9a-f]{20})?$/.test(kept.to) ? kept.to : "/"), headers);
  } catch (e) { return signInProblem(e); }
}
