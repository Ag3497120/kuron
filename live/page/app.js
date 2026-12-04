import { nanoStatus, openNano, writeCode } from "./nano.js";
import { runChecks } from "./harness.js";
import { buildTickets } from "./build.js";
import { buildApp } from "./assemble.js";
import { screenFor, windowText, loadDesign, saveDesign } from "./flow.js";
import { show, showError, count, showTickets, showDone } from "./screens.js";
import { apiBase, takeSession, getSession, dropSession, getMe, requestDesign } from "./client.js";

export async function startApp(deps = {}) {
  const doc = deps.doc ?? document;
  const fetch = deps.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const nano = deps.nano ?? { status: () => nanoStatus(), open: (o) => openNano(o), write: (base, prompt) => writeCode(base, prompt) };
  const check = deps.check ?? ((args) => runChecks(args));
  const search = deps.search ?? location.search;
  const hash = deps.hash ?? location.hash;
  const cleanUrl = deps.cleanUrl ?? (() => history.replaceState(null, "", location.pathname));
  const makeUrl = deps.makeUrl ?? ((blob) => URL.createObjectURL(blob));
  const api = deps.api ?? apiBase(doc);
  const storage = deps.storage !== undefined ? deps.storage : (() => { try { return localStorage; } catch (e) { return null; } })();

  const $ = (id) => doc.getElementById(id);

  let base = null;
  let saved = null;

  const message = (e) => (e && e.message ? String(e.message) : String(e));

  async function init() {
    show(doc, "checking");

    const status = await nano.status();

    if (status !== "available" && status !== "downloadable" && status !== "downloading") {
      $("unsupported-state").textContent = status;
      show(doc, "unsupported");
      return;
    }

    if (api === "") {
      showError(doc, "not-configured");
      return;
    }

    const token = getSession(storage);
    const me = await getMe({ fetch, api, token });
    if (token && me && typeof me === "object" && me.signedIn === false) {
      dropSession(storage);
    }

    saved = loadDesign(storage);

    for (const el of doc.querySelectorAll("[data-signin]")) {
      el.setAttribute("href", api + "/api/live/login");
    }

    const screen = screenFor({ nano: status, me });
    if (screen === "server") {
      showError(doc, "server");
      return;
    }
    if (screen === "closed") {
      $("window").textContent = windowText(me);
    } else if (screen === "used") {
      $("who-used").textContent = me.login;
      $("rebuild").hidden = !saved;
      $("no-saved").hidden = !!saved;
    } else if (screen === "compose") {
      $("who").textContent = me.login;
      count(doc);
    }
    show(doc, screen);
  }

  async function getModel() {
    $("get-model").disabled = true;
    $("model-progress").hidden = false;

    try {
      base = await nano.open({ onProgress: (x) => { $("model-progress").value = x; $("model-note").textContent = Math.round(x * 100) + "%"; } });
    } catch (e) {
      $("get-model").disabled = false;
      showError(doc, "nano", message(e));
      return;
    }

    $("get-model").disabled = false;
    await init();
  }

  async function send() {
    const idea = $("idea").value.trim();
    if (!idea) return;

    $("send").disabled = true;
    show(doc, "designing");
    $("elapsed").textContent = "";

    const start = Date.now();
    const timer = setInterval(() => {
      $("elapsed").textContent = Math.floor((Date.now() - start) / 1000) + " s";
    }, 1000);

    let res;
    try {
      res = await requestDesign({ fetch, api, token: getSession(storage), idea });
    } finally {
      clearInterval(timer);
      $("send").disabled = false;
    }

    if (res.error) {
      showError(doc, res.error.code, "", res.error.retry === true);
      return;
    }

    saveDesign(storage, res.data);
    saved = res.data;
    await build(res.data.design, res.data.cost);
  }

  async function build(design, cost) {
    const onEvent = showTickets(doc, design);

    let result;
    try {
      if (base === null) base = await nano.open({});
      result = await buildTickets(design, { write: (prompt) => nano.write(base, prompt), check, onEvent });
    } catch (e) {
      showError(doc, "nano", message(e));
      return;
    }

    const html = buildApp({ page: design.page, functions: result.functions, start: design.start });
    const url = makeUrl(new Blob([html], { type: "text/html" }));
    showDone(doc, { design, cost, result, html, url });
  }

  $("get-model").addEventListener("click", () => { getModel(); });
  $("idea").addEventListener("input", () => { count(doc); });
  $("send").addEventListener("click", () => { send(); });
  $("retry").addEventListener("click", () => { init(); });
  $("rebuild").addEventListener("click", () => { if (saved) build(saved.design, saved.cost); });
  $("rebuild-done").addEventListener("click", () => { if (saved) build(saved.design, saved.cost); });
  $("signout").addEventListener("click", () => { dropSession(storage); init(); });

  if (takeSession(hash, storage)) {
    cleanUrl();
  }

  const e = new URLSearchParams(search).get("e");
  if (e) {
    cleanUrl();
    showError(doc, e);
    return;
  }

  await init();
}
