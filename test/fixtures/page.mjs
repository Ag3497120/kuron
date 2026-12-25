// Shared by the tests of the app's page. No model is called.
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { until } from "./host.mjs";

const file = (f) => new URL("../../" + f, import.meta.url);
const nodeFetch = globalThis.fetch;
let loads = 0;
// The app's page (app/index.html and app/app.js, in jsdom), its calls answered by answer(path, body). lang: the page's
// language. tell(event): what its host would tell it while it runs.
export async function page(t, answer, { lang = "ja", site = false } = {}) {
  let html = readFileSync(file("app/index.html"), "utf8");
  if (site) html = html.replace('<html lang="ja">', '<html lang="ja" data-site="try">'); // as pages/build.mjs does
  const { window } = new JSDOM(html, { url: "http://127.0.0.1/?token=t", runScripts: "outside-only", pretendToBeVisual: true });
  window.localStorage.setItem("kuron.lang", lang);
  for (const f of ["app/i18n-table.js", "app/i18n.js"]) window.eval(readFileSync(file(f), "utf8"));
  // what jsdom leaves out of a dialog, and a live connection that only tell() speaks on
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true };
  window.HTMLDialogElement.prototype.close = function () { this.open = false };
  let live = null;
  const calls = [], given = {
    window, document: window.document, location: window.location, localStorage: window.localStorage, Option: window.Option, EventSource: class { constructor() { live = this } close() {} },
    fetch: async (url, init) => {
      if (!String(url).startsWith("/")) return nodeFetch(url, init);
      const body = init?.body ? JSON.parse(init.body) : null;
      calls.push({ path: String(url), body });
      return answer(String(url), body);
    },
  };
  const was = Object.fromEntries(Object.keys(given).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(given)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of Object.entries(was)) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; window.close(); });
  await import(file("app/app.js").href + "?page=" + ++loads);
  const $ = (s) => window.document.querySelector(s);
  await until(() => $("#cloud-usage").title, "the page to read the state");
  await until(() => live?.onmessage, "the page to listen");
  return { $, calls, window, tell: (e) => live.onmessage({ data: JSON.stringify(e) }), open: async () => { $("#settings-btn").click(); await until(() => $("#settings").open, "the settings") }, save: () => $("#settings-form").dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true })) };
}
