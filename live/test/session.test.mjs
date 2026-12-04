import { test } from "node:test";
import assert from "node:assert/strict";
import { signSession, readSession, parseCookies, cookie, randomHex, json, redirect } from "../server/session.js";

const SECRET = "test-secret-0123456789abcdef";

test("a signed session reads back until it expires", async () => {
  const t = await signSession({ id: 42, login: "octo", exp: 2000 }, SECRET);
  assert.equal(typeof t, "string");
  assert.match(t, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(await readSession(t, SECRET, 1999), { id: 42, login: "octo", exp: 2000 });
  assert.equal(await readSession(t, SECRET, 2000), null);
  assert.equal(await readSession(t, SECRET, 5000), null);
});

test("a forged, re-signed or broken token reads as null", async () => {
  const t = await signSession({ id: 42, login: "octo", exp: 2000 }, SECRET);
  const [body, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ id: 1, login: "x", exp: 9999 })).toString("base64url") + "." + sig;
  assert.equal(await readSession(forged, SECRET, 1000), null);
  assert.equal(await readSession(t, "another-secret-value-000000", 1000), null);
  const flipped = body + "." + (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  assert.equal(await readSession(flipped, SECRET, 1000), null);
  for (const junk of ["", "abc", "a.b.c", ".", body + ".", "." + sig, "%%%.%%%", null, undefined, 42])
    assert.equal(await readSession(junk, SECRET, 1000), null, "junk: " + String(junk));
});

test("a payload without a numeric exp never reads back", async () => {
  const t = await signSession({ id: 1, login: "a", exp: "9999" }, SECRET);
  assert.equal(await readSession(t, SECRET, 1), null);
  const u = await signSession({ id: 1, login: "a" }, SECRET);
  assert.equal(await readSession(u, SECRET, 1), null);
});

test("a missing or short secret is refused", async () => {
  await assert.rejects(signSession({ id: 1, exp: 5 }, ""));
  await assert.rejects(signSession({ id: 1, exp: 5 }, "short"));
  await assert.rejects(signSession({ id: 1, exp: 5 }, undefined));
  const t = await signSession({ id: 1, login: "a", exp: 5 }, SECRET);
  assert.equal(await readSession(t, "", 1), null);
  assert.equal(await readSession(t, undefined, 1), null);
});

test("unicode logins survive the round trip", async () => {
  const t = await signSession({ id: 3, login: "名前-ü", exp: 10 }, SECRET);
  assert.deepEqual(await readSession(t, SECRET, 1), { id: 3, login: "名前-ü", exp: 10 });
});

test("cookies parse without decoding", () => {
  assert.deepEqual(parseCookies("a=1; kl_session=xyz.abc;  b = two "), { a: "1", kl_session: "xyz.abc", b: "two" });
  assert.deepEqual(parseCookies(""), {});
  assert.deepEqual(parseCookies(null), {});
  assert.deepEqual(parseCookies(undefined), {});
  assert.deepEqual(parseCookies("broken; c=3"), { c: "3" });
  assert.equal(parseCookies("x=a=b").x, "a=b");
  assert.equal(parseCookies("e=%20").e, "%20");
});

test("cookie strings", () => {
  assert.equal(cookie("kl_session", "v", { maxAge: 86400 }), "kl_session=v; Max-Age=86400; Path=/; HttpOnly; Secure; SameSite=Lax");
  assert.equal(cookie("kl_state", "", { maxAge: 0, path: "/api/live" }), "kl_state=; Max-Age=0; Path=/api/live; HttpOnly; Secure; SameSite=Lax");
});

test("randomHex", () => {
  const a = randomHex(16);
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, randomHex(16));
  assert.match(randomHex(4), /^[0-9a-f]{8}$/);
});

test("json responses are never cached", async () => {
  const r = json(409, { error: "used" });
  assert.equal(r.status, 409);
  assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { error: "used" });
});

test("redirects carry every cookie", () => {
  const r = redirect("/live/?e=state", ["a=1; Path=/", "b=2; Path=/"]);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/live/?e=state");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(r.headers.getSetCookie(), ["a=1; Path=/", "b=2; Path=/"]);
  assert.deepEqual(redirect("/live/").headers.getSetCookie(), []);
});
