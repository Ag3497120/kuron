// Check: the chat hands parts_search, delegate_start and delegate_update (lib/hands.js) say the new words, the two
// delegate hands take tests, write_page tells about data-include and edit_page, edit_page comes right after it, and
// every other hand reads exactly as before.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shape, TESTS_SCHEMA } from "./lib.mjs";
import { HAND_PARTS_SEARCH, HAND_DELEGATE_START, HAND_DELEGATE_UPDATE, WRITE_PAGE_MORE, EDIT_PAGE, EDIT_PAGE_INPUT, WHERE_OLD, WHERE_NEW, PEN_NAME_DESC, PEN_TEXT_DESC, SVG_MORE, WHERE_LIST_OLD, WHERE_LIST_NEW } from "./texts.mjs";

const { HANDS, shapeProblems } = await import("../../lib/hands.js");
const want = JSON.parse(readFileSync(new URL("./snap-hands.json", import.meta.url), "utf8"));
want.find((h) => h.name === "parts_search").description = HAND_PARTS_SEARCH;
const start = want.find((h) => h.name === "delegate_start");
start.description = HAND_DELEGATE_START;
start.input.properties.tests = TESTS_SCHEMA;
const update = want.find((h) => h.name === "delegate_update");
update.description = HAND_DELEGATE_UPDATE;
update.input.properties.tests = TESTS_SCHEMA;
// 12-02 evening: write_page tells about data-include and edit_page, and edit_page follows it, with its roles.
const wp = want.find((h) => h.name === "write_page");
wp.description += WRITE_PAGE_MORE;
// 12-02 night (kuron#1): every pair of a data-where must match.
assert.ok(wp.description.includes(WHERE_OLD));
wp.description = wp.description.replace(WHERE_OLD, WHERE_NEW);
// 12-02 night: write_page tells about data-svg; define_screen has a pen part, an image in list rows, and a list's where
// takes every pair. The part properties are shared by every hand that takes parts.
wp.description = wp.description.replace(WHERE_NEW, WHERE_NEW + SVG_MORE);
const fix = (props, rowKinds) => {
  if (props.kind.enum.includes("drawing") && !props.kind.enum.includes("pen")) props.kind.enum.splice(props.kind.enum.indexOf("drawing") + 1, 0, "pen");
  if (rowKinds && !props.kind.enum.includes("image")) props.kind.enum.push("image");
  props.name.description = PEN_NAME_DESC;
  props.text.description = PEN_TEXT_DESC;
  props.where.description = props.where.description.replace(WHERE_LIST_OLD, WHERE_LIST_NEW);
};
const walk = (o) => {
  if (!o || typeof o !== "object") return;
  if (o.properties && o.properties.kind && o.properties.kind.enum && o.properties.where) fix(o.properties, !o.properties.row);
  for (const v of Object.values(o)) walk(v);
};
for (const h of want) walk(h.input);
want.splice(want.indexOf(wp) + 1, 0, { name: "edit_page", roles: wp.roles, description: EDIT_PAGE, input: EDIT_PAGE_INPUT });
// 12-05 (edit mode): define_screen keeps the platform the person chose; the designer can ask the person (ask_person),
// right before delegate_checks.
const dsc = want.find((h) => h.name === "define_screen");
const dp = dsc.input.properties, dpk = Object.keys(dp), at = dpk.indexOf("frame") + 1;
dsc.input.properties = Object.fromEntries([...dpk.slice(0, at).map((k) => [k, dp[k]]), ["platform", { type: "string", description: "what it runs on, as the person chose it in edit mode (e.g. iPhone, Windows・Chrome); leave it out to keep it" }], ...dpk.slice(at).map((k) => [k, dp[k]])]);
want.splice(want.findIndex((h) => h.name === "delegate_checks"), 0, { name: "ask_person", roles: ["chat"], description: "Ask the person one question with 2 to 4 short answers they can press (they may also write their own). Use it when a change the person made by hand in edit mode, or a request, leaves a decision that changes what the system does or who uses it. Your turn ends after you ask: the answer comes back as the person's next message.", input: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } } }, required: ["question", "options"] } });
// 12-05 night (sharing stages, the web): a stage someone else shared has a designer of its own role, "shared", with the
// stage's hands and the app's hands that read the catalog, show the scene or ask the person (no jobs, no extending, no
// recorder); two web hands join the turn of a designer that may search and has no search of its own (role "web").
const SHARED = ["overview", "query", "apply", "define_screen", "notify", "play_sounds", "shape_sound", "draw", "write_page", "edit_page", "set_stage", "set_timer", "write_brief", "add_check", "remove_check", "set_reality", "show_scene", "parts_search", "parts_describe", "parts_try", "ask_person"];
for (const h of want) if (SHARED.includes(h.name)) h.roles = [...h.roles, "shared"];
want.push(
  { name: "web_search", roles: ["web"], description: "Search the web. Returns up to count (default 6, at most 10) results: title, address and a sentence or two from each. Read a page with web_fetch.", input: { type: "object", properties: { query: { type: "string" }, count: { type: "number" } }, required: ["query"] } },
  { name: "web_fetch", roles: ["web"], description: "Read one web page (http or https) as text, at most maxChars characters (default 12000, at most 40000). Pages on this computer or the local network are refused.", input: { type: "object", properties: { url: { type: "string" }, maxChars: { type: "number" } }, required: ["url"] } },
);
// 12-05 night: the Mac app's delegate_start can run a job alongside others (parallel), as kuron delegate can.
const dst = want.find((h) => h.name === "delegate_start");
dst.input.properties.parallel = { type: "boolean" };
dst.description = dst.description.replace(" Returns the job id.", " parallel: true lets this job run alongside the others when it shares no file with them (a model that answers quickly, such as a Claude implementer, gains the most). Returns the job id.");
assert.deepEqual(shape(HANDS), want);
const ds = HANDS.find((h) => h.name === "delegate_start");
assert.deepEqual(shapeProblems(ds.input, { goal: "g", spec: "s", files: [{ path: "a" }], check: "c", tests: [{ path: "t.js" }] }), ["input.tests[0].content is missing"]);
console.log("hands: ok");
