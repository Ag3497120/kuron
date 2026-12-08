// The hands an LLM uses to behave as a system. Each hand checks only the shape of what it is given and
// answers in words; it never judges content, guesses meaning or fills gaps — the LLM does that.
import { CONTRACTS } from "./realworld.js";

const KINDS = ["heading", "text", "metric", "input", "select", "button", "list", "table", "badge", "chart", "image", "divider", "camera", "mic", "sounds", "output", "speak", "drawing", "pen", "page", "stage"];
const ROW_KINDS = ["heading", "text", "badge", "button", "metric", "image"];
const partProps = {
  kind: { type: "string", enum: KINDS },
  from: { type: "string", description: "where it comes from: said: the person's own words, quoted exactly | part: a catalog family id | added: why you added it yourself" },
  text: { type: "string", description: "visible text; insert a value by its name in braces, e.g. {clock}; counts as {count:collection} or {count:collection|property=value}; inside a row {property}; for an image, an SVG in braces, e.g. {writing}, shows as a picture" },
  label: { type: "string" },
  name: { type: "string", description: "input/select/pen: the name its value is sent under; a pen sends what was drawn on it, as SVG, with any press on the same screen, then clears" },
  inputType: { type: "string", enum: ["text", "number", "date", "longtext"] },
  options: { type: "array", items: { type: "string" } },
  intent: { type: "string", description: "button / camera / mic / output: what happens, in plain words; it is sent to you when used" },
  goto: { type: "string", description: "button: screen to show after it" },
  collection: { type: "string", description: "list / table / chart: the collection shown" },
  where: { type: "object", description: "list: show only items whose properties equal the values (every pair must match), e.g. {\"done\": false}" },
  order: { type: "object", properties: { property: { type: "string" }, values: { type: "array", items: { type: "string" }, description: "word values in display order (first shown first)" }, direction: { type: "string", enum: ["ascending", "descending"] } } },
  columns: { type: "array", items: { type: "string" } },
  empty: { type: "string" },
  every: { type: "number", description: "camera / mic / output: seconds between automatic sends (0 = only on a button)" },
  value: { type: "string", description: "drawing: the value that holds the SVG (draw). page: the value that holds your HTML (write_page). stage: the value that holds the stage (set_stage)" },
};
const BODY = { type: "object", properties: {
  id: { type: "string" }, tags: { type: "array", items: { type: "string" }, description: "names rules use to pick bodies" }, from: { type: "string", description: "where it comes from (said: / part: / added:, as for screen parts)" },
  shape: { type: "string", enum: ["rect", "circle", "text"] }, text: { type: "string", description: "words or an emoji drawn at its centre; may name a counter or a value in braces" },
  x: { description: "centre, in stage units; any number here may be [min, max] for a random one" }, y: {}, w: {}, h: {}, r: {}, size: { description: "text size" }, radius: {},
  vx: { description: "units per second" }, vy: {}, ax: {}, ay: { description: "acceleration, e.g. gravity" },
  live: { type: "object", description: "fields that follow live values the device senses, on every frame: {\"ax\": \"tilt.x * 600\", \"ay\": \"tilt.y * 600\"} (fields x, y, vx, vy, ax, ay, w, h; values and expressions as in write_page's data-live-*)" },
  fill: { type: "string" }, stroke: { type: "string" },
  edges: { type: "string", enum: ["none", "bounce", "stop", "wrap", "leave"], description: "what the stage's edges do to it; leave = it is removed once outside" },
  follow: { type: "string", enum: ["pointer", "pointer-x", "pointer-y"] },
  keys: { type: "object", description: "key name → {set:{vx,vy}} while held, or {push:{vx,vy}} once when pressed, e.g. {\"ArrowLeft\":{\"set\":{\"vx\":-220}},\"Space\":{\"push\":{\"vy\":-380}}}" },
  life: { description: "seconds until it disappears" } }, required: ["shape", "x", "y"] };
const rowPart = { type: "object", properties: { ...partProps, kind: { type: "string", enum: ROW_KINDS } }, required: ["kind"] };
const part = { type: "object", properties: { ...partProps, row: { type: "array", items: rowPart } }, required: ["kind"] };

// Turn a part as the LLM wrote it into what the face draws. This only renames fields; it decides nothing.
function facePart(p) {
  const q = { ...p };
  if (p.collection) q.source = p.collection;
  if (p.intent) q.action = p.intent;
  if (p.where && typeof p.where === "object") { const [k, v] = Object.entries(p.where)[0] || []; if (k !== undefined) { q.whereField = k; q.whereValue = String(v) } }
  if (p.order && p.order.property) { q.sortField = p.order.property; q.sortValues = p.order.values || []; q.sortDesc = p.order.direction === "descending" }
  if (p.kind === "sounds") q.source = "__sounds";
  if (p.kind === "output") q.gains = "__bands";
  if (p.kind === "drawing" || p.kind === "page" || p.kind === "stage") q.field = p.value;
  if (p.row) q.row = p.row.map(facePart);
  return q;
}

const text = o => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }] });
const fail = m => ({ content: [{ type: "text", text: m }], isError: true });

export const HANDS = [
  { name: "overview", roles: ["setup", "event", "request", "judge"],
    description: "See the whole world briefly: the brief, values, each collection's count, properties and latest items, screens and their intents, timers.",
    input: { type: "object", properties: {} },
    run: ({ world }) => text(world.overview()) },
  { name: "query", roles: ["setup", "event", "request", "judge"],
    description: "Read items of one collection, optionally only those whose properties equal the given values, or by ids.",
    input: { type: "object", properties: { collection: { type: "string" }, where: { type: "object" }, ids: { type: "array", items: { type: "string" } }, limit: { type: "number" } }, required: ["collection"] },
    run: ({ world }, a) => text(world.query(a)) },
  { name: "apply", roles: ["setup", "event", "request"],
    description: "Change the world in one batch. changes: {op:\"add\", collection, item} | {op:\"update\", collection, id, set} | {op:\"remove\", collection, id} | {op:\"order\", collection, ids}. values: named single values to set. New collections are created by adding to them. Returns what was done and any problems to fix.",
    input: { type: "object", properties: { changes: { type: "array", items: { type: "object", properties: { op: { type: "string", enum: ["add", "update", "remove", "order"] }, collection: { type: "string" }, id: { type: "string" }, item: { type: "object" }, set: { type: "object" }, ids: { type: "array", items: { type: "string" } } }, required: ["op", "collection"] } }, values: { type: "object" } } },
    run: ({ world }, a) => { const r = world.apply(a); return r.problems.length ? { ...text(r), isError: r.done.length === 0 } : text(r) } },
  { name: "define_screen", roles: ["setup", "request", "event"],
    description: "Create or replace one screen of the system. device: what it runs on, in words (e.g. reception tablet). frame: how it is drawn. Parts are drawn top to bottom. A screen stays as defined until you define it again.",
    input: { type: "object", properties: { name: { type: "string" }, device: { type: "string" }, frame: { type: "string", enum: ["website", "phone", "desktop", "iot", "terminal", "watch", "panel"] }, platform: { type: "string", description: "what it runs on, as the person chose it in edit mode (e.g. iPhone, Windows・Chrome); leave it out to keep it" }, parts: { type: "array", items: part } }, required: ["name", "device", "frame", "parts"] },
    run: ({ world }, a) => {
      const bad = (a.parts || []).filter(p => !KINDS.includes(p.kind)).map(p => p.kind);
      if (bad.length) return fail(`unknown part kinds: ${bad.join(", ")}. Use: ${KINDS.join(", ")}`);
      // each kind's required fields (shape only)
      const NEED = { heading: ["text"], text: ["text"], metric: ["label", "text"], badge: ["text"], button: ["text"], input: ["name"], select: ["name", "options"], list: ["collection"], table: ["collection"], chart: ["collection"], drawing: ["value"], page: ["value"], stage: ["value"], speak: ["text"], image: ["text"] };
      const missing = [];
      const look = (list, where) => list.forEach((p, i) => { for (const k of NEED[p.kind] || []) if (p[k] === undefined || p[k] === "") missing.push(`${where}[${i}] ${p.kind} needs ${k}`); if (p.where && typeof p.where === "object" && Object.keys(p.where).length !== 1) missing.push(`${where}[${i}] ${p.kind} where must name exactly one property (it has ${Object.keys(p.where).length})`); if (p.row) look(p.row, `${where}[${i}].row`) });
      look(a.parts || [], "parts");
      if (missing.length) return fail("not saved, fix and call again: " + missing.slice(0, 12).join("; "));
      const d = world.data, i = d.screens.findIndex(x => x.name === a.name), old = i >= 0 ? d.screens[i] : null;
      // a device whose form the person chose by hand (edit mode) keeps it until the person is asked
      const chosen = (old && old.chosen) || (d.screens.find(x => x.device === a.device && x.chosen) || {}).chosen;
      if (chosen && a.frame !== chosen.frame) return fail(`not saved: the person chose ${chosen.platform || chosen.frame} for "${a.device}" (frame "${chosen.frame}"); keep frame "${chosen.frame}", or ask the person (ask_person) before you change it`);
      const s = { name: a.name, device: a.device, frame: a.frame, parts: a.parts };
      const platform = a.platform !== undefined ? a.platform : old && old.platform !== undefined ? old.platform : chosen && chosen.platform;
      if (platform) s.platform = platform;
      // the model's real screen size the person chose stays with the device
      const viewport = (old && old.viewport) || (chosen && chosen.viewport);
      if (viewport) s.viewport = viewport;
      if (chosen) s.chosen = chosen;
      if (i >= 0) d.screens[i] = s; else d.screens.push(s);
      world.changed("screens"); return text(`screen "${a.name}" saved with ${a.parts.length} parts`);
    } },
  { name: "notify", roles: ["event", "request"],
    description: "Show a short message to the person using the system.",
    input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    run: ({ emit }, a) => { emit({ type: "notice", text: a.text }); return text("shown") } },
  { name: "look", roles: ["event"],
    description: "See the camera picture that came with this event.",
    input: { type: "object", properties: {} },
    run: ({ turn }) => turn.images && turn.images.length
      ? { content: turn.images.map(d => { const m = /^data:([^;]+);base64,(.+)$/.exec(d) || []; return { type: "image", mimeType: m[1] || "image/jpeg", data: m[2] || "" } }) }
      : fail("no camera picture came with this event") },
  { name: "listen", roles: ["event"],
    description: "Hear what came with this event from the microphone or the earphone output: loudness, level per band, rising bands, words heard.",
    input: { type: "object", properties: {} },
    run: ({ turn }) => turn.sound ? text(turn.sound) : fail("no sound came with this event") },
  { name: "play_sounds", roles: ["setup", "event", "request"],
    description: "Set the test sounds the sounds part plays (replaces the list). Each sound follows the exact shape.",
    input: { type: "object", properties: { sounds: { type: "array", items: CONTRACTS.sounds } }, required: ["sounds"] },
    run: ({ world }, a) => { world.data.output.sounds = a.sounds; world.changed("state"); return text(`${a.sounds.length} test sounds set`) } },
  { name: "shape_sound", roles: ["setup", "event", "request"],
    description: "Set the bands the output part applies to the sound going to the earphones (replaces the list).",
    input: { type: "object", properties: { bands: { type: "array", items: CONTRACTS.output } }, required: ["bands"] },
    run: ({ world }, a) => { world.data.output.bands = a.bands; world.changed("state"); return text(`${a.bands.length} bands set`) } },
  { name: "speak", roles: ["event", "request"],
    description: "Say something aloud through the person's speakers or earphones.",
    input: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    run: ({ emit }, a) => { emit({ type: "speak", text: a.text }); return text("spoken") } },
  { name: "draw", roles: ["setup", "event", "request"],
    description: "Draw a picture as SVG into a named value; a drawing part shows it. The picture can be the face itself (a board, a map, cards, a scene): give any element data-intent=\"what touching it means, in plain words\" and touching it sends you that intent, with the element's other data-* attributes as inputs (e.g. data-cell=\"b3\"). Text may name values in braces, e.g. {score}, so it follows the world without redrawing. It may move (SVG animate, CSS in a style element). No scripts, no outside images.",
    input: { type: "object", properties: { value: { type: "string" }, svg: { type: "string" } }, required: ["value", "svg"] },
    run: ({ world }, a) => { if (!/^\s*<svg[\s>]/.test(a.svg)) return fail("svg must start with <svg"); if (world.data.collections[a.value]) return fail(`"${a.value}" is the name of a collection; use another name`); world.data.values[a.value] = a.svg; world.changed("state"); return text("drawn") } },
  { name: "write_page", roles: ["setup", "event", "request"],
    description: "Write a face of your own as HTML and CSS into a named value; a page part shows it exactly as written (scoped to that screen). Use it when the look and layout matter and the ordinary parts would flatten the idea. No scripts and nothing from outside (no links, images by URL, fonts); inline SVG and emoji are fine. Set both the background and the text colour of what you write (the device frame around it may be light or dark). Text and attributes may name values in braces ({score}, style=\"width:{percent}%\"). <template data-each=\"collection\" data-where='{\"property\":value}' data-sort=\"property\" data-empty=\"…\">…{property}…</template> is written once per item; with several pairs in data-where, every pair must match. An element whose data-svg attribute names a value in braces shows the SVG that value holds, such as what a pen part sent. Give what does something (data-intent, data-live-*, data-download) and the headings a data-from=\"said: the person's words | part: a family id | added: why\" so the person can see where it came from. Live values the device senses many times a second can drive a page without you (no press, no turn): data-live-style=\"transform: translate({face.x * 30}px, {face.y * 20}px)\" and data-live-text=\"{mic.note}\" are applied on every frame, and data-live-when=\"mic.clapped == 2\" on an element with data-intent presses that intent once each time it turns true (the live values come along as inputs.live). Values: pointer.x/y, tilt.x/y (-1..1; the pointer stands in where there is no sensor), motion.steps, motion.step, face.x/y/seen/size (where the viewer is, from the camera), mic.level, mic.pitch, mic.midi, mic.note, mic.claps, mic.clapped, place.lat/lon/accuracy, time.t; expressions use + - * / %, comparisons, && || !, ?:, and min max abs clamp round floor ceil sin cos sqrt. The person allows the sensors with one press on the page. Files: <input type=\"file\" name=\"…\"> lets the person choose one; with the next press, a text file (CSV, JSON, plain text) comes as that input {name, type, size, text}, and a picture comes as the press's picture (see it with look). data-download=\"value\" data-filename=\"report.csv\" saves that value as a file when touched. Anything with data-intent=\"…\" can be touched and sends you that intent with its other data-* attributes, the item it was written for, and the values of the page's named input/select/textarea fields; a field with data-intent sends when changed. data-key=\"ArrowLeft\" lets a key do the same; data-point adds where it was touched (px, py from 0 to 1); an element with data-drag can be dropped on one with data-drop-intent=\"…\", which sends that intent with both. What several pages share (styles, a top bar) can be written once into a value of its own: an empty element with data-include=\"that value\" is replaced by that value's HTML. To change part of a written page, use edit_page instead of writing it again.",
    input: { type: "object", properties: { value: { type: "string" }, html: { type: "string" } }, required: ["value", "html"] },
    run: ({ world }, a) => { if (/<script[\s>]/i.test(a.html)) return fail("not saved: a page cannot hold scripts; what happens is yours to do when an intent reaches you"); if (world.data.collections[a.value]) return fail(`"${a.value}" is the name of a collection; use another name`); for (const m of a.html.matchAll(/data-where\s*=\s*(?:'([^']*)'|"([^"]*)")/g)) {
  const raw = m[1] !== undefined ? m[1] : m[2];
  const text = m[1] !== undefined ? raw : raw.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
  if (parsed === null || Array.isArray(parsed) || typeof parsed !== "object") {
    return fail(`not saved: data-where must be a JSON object of property: value pairs, all of which must match (for example data-where='{"status":"new","project":"Work"}'); this one is not: ${raw}`);
  }
}
world.data.values[a.value] = a.html; world.changed("state"); const names = []; const re = /data-include\s*=\s*"([^"]*)"/g; let m; while ((m = re.exec(a.html)) !== null) { if (!world.data.values[m[1]] && !names.includes(m[1])) names.push(m[1]); } const note = names.length ? "; data-include names no page yet: " + names.join(", ") : ""; return text("page written" + note) } },
  { name: "edit_page", roles: ["setup", "event", "request", "chat", "shared"],
    description: "Change part of a page you wrote with write_page without writing it again: each edit replaces one exact piece of the page's text (old, which must appear exactly once) with new text, in order. When an edit does not fit, nothing changes. Use it for small changes; write the page again only when most of it changes.",
    input: { type: "object", properties: { value: { type: "string" }, edits: { type: "array", items: { type: "object", properties: { old: { type: "string" }, new: { type: "string" } }, required: ["old", "new"] } } }, required: ["value", "edits"] },
    run: ({ world }, a) => { if (typeof world.data.values[a.value] !== "string") return fail('"' + a.value + '" holds no page; write it with write_page first'); let page = world.data.values[a.value]; for (let i = 0; i < a.edits.length; i++) { const e = a.edits[i]; const n = i + 1; if (e.old === "") return fail("edit " + n + ": old is empty; nothing was changed"); const count = page.split(e.old).length - 1; if (count !== 1) return fail("edit " + n + ": the old text appears " + count + " times in \"" + a.value + "\", not once; give a longer piece of the page; nothing was changed"); const at = page.indexOf(e.old); page = page.slice(0, at) + e.new + page.slice(at + e.old.length); } if (/<script[\s>]/i.test(page)) return fail("not saved: a page cannot hold scripts; what happens is yours to do when an intent reaches you"); for (const m of page.matchAll(/data-where\s*=\s*(?:'([^']*)'|"([^"]*)")/g)) {
  const raw = m[1] !== undefined ? m[1] : m[2];
  const text = m[1] !== undefined ? raw : raw.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
  if (parsed === null || Array.isArray(parsed) || typeof parsed !== "object") {
    return fail(`not saved: data-where must be a JSON object of property: value pairs, all of which must match (for example data-where='{"status":"new","project":"Work"}'); this one is not: ${raw}`);
  }
}
world.data.values[a.value] = page; world.changed("state"); const names = []; const re = /data-include\s*=\s*"([^"]*)"/g; let m; while ((m = re.exec(page)) !== null) { if (!world.data.values[m[1]] && !names.includes(m[1])) names.push(m[1]); } const note = names.length ? "; data-include names no page yet: " + names.join(", ") : ""; return text("page edited (" + a.edits.length + " edits)" + note) } },
  { name: "set_stage", roles: ["setup", "event", "request"],
    description: "For what must move or answer many times a second (things falling, flowing, bouncing, steered by keys or the pointer), where you cannot answer each instant yourself: declare bodies and reflex rules into a named value; a stage part runs them every frame on the person's device. Reflexes only move, remove, spawn and count; everything that means something (a level cleared, a life lost, a pose to judge) you ask to be told with do:\"tell\" and decide yourself — then change values, or set the stage again for what comes next (setting it restarts it). Rules: when \"touch\" (a meets b), \"edge\" (a reaches an edge), \"every\" (seconds), \"key\", \"tap\" (a, or anywhere), \"count\" (a counter reaches a number from where it started, rising or falling; once), \"live\" (test, an expression over live values such as mic.clapped == 1, turns true). A body's live fields follow what the device senses (a phone's tilt as gravity, the viewer's place from the camera). Each rule's then is a list of {do:\"bounce\"|\"remove\"|\"stop\"|\"set\"|\"spawn\"|\"count\"|\"pause\"|\"resume\"|\"tell\"}; who is \"a\", \"b\", an id or a tag. tell sends you its intent with the counters, the seconds run and the bodies involved; pause:true holds the stage until you have answered; picture:true sends a camera picture too (with camera:true the camera is the stage's background).",
    input: { type: "object", properties: { value: { type: "string" }, stage: { type: "object", properties: {
      width: { type: "number" }, height: { type: "number" }, background: { type: "string" }, camera: { type: "boolean" }, counters: { type: "object" },
      bodies: { type: "array", items: BODY },
      rules: { type: "array", items: { type: "object", properties: {
        when: { type: "string", enum: ["touch", "edge", "every", "key", "tap", "count", "live"] }, test: { type: "string", description: "for when live: an expression over live values (as in data-live-when); the rule runs once each time it turns true" }, a: { type: "string", description: "id or tag" }, b: { type: "string" },
        edge: { type: "string", enum: ["left", "right", "top", "bottom", "any"] }, seconds: { type: "number" }, key: { type: "string" }, counter: { type: "string" }, reaches: { type: "number" },
        then: { type: "array", items: { type: "object", properties: { do: { type: "string", enum: ["bounce", "remove", "stop", "set", "spawn", "count", "pause", "resume", "tell"] }, who: { type: "string" }, props: { type: "object" }, body: BODY, counter: { type: "string" }, by: {}, intent: { type: "string" }, pause: { type: "boolean" }, picture: { type: "boolean" } }, required: ["do"] } } }, required: ["when", "then"] } } }, required: ["width", "height", "bodies"] } }, required: ["value", "stage"] },
    run: ({ world }, a) => { if (world.data.collections[a.value]) return fail(`"${a.value}" is the name of a collection; use another name`); world.data.values[a.value] = a.stage; world.changed("state"); return text(`stage set with ${a.stage.bodies.length} bodies and ${(a.stage.rules || []).length} rules`) } },
  { name: "set_timer", roles: ["setup", "request"],
    description: "Run an intent every N seconds while the system is open (e.g. time passing, a sensor drifting). Same name replaces; everySec 0 removes; otherwise at least 5.",
    input: { type: "object", properties: { name: { type: "string" }, everySec: { type: "number" }, intent: { type: "string" } }, required: ["name", "everySec", "intent"] },
    run: ({ world }, a) => {
      if (a.everySec > 0 && a.everySec < 5) return fail("everySec must be 0 (remove) or at least 5; nothing was set");
      const d = world.data; d.timers = d.timers.filter(t => t.name !== a.name);
      if (a.everySec > 0) d.timers.push({ name: a.name, every: a.everySec, intent: a.intent });
      world.changed("timers"); return text(a.everySec > 0 ? "timer set" : "timer removed");
    } },
  { name: "write_brief", roles: ["setup", "request"],
    description: "Write the system's name and its brief: how it behaves, its roles, rules and what each intent should do. You get this brief on every turn.",
    input: { type: "object", properties: { name: { type: "string" }, lang: { type: "string", description: "language code of everything the person sees, e.g. ja, en" }, brief: { type: "string" }, sources: { type: "array", description: "where the brief's rules come from: one entry per rule, {rule: the rule in a few words, from: said: the person's words quoted exactly | part: a catalog family id | added: why}", items: { type: "object", properties: { rule: { type: "string" }, from: { type: "string" } }, required: ["rule", "from"] } } }, required: ["name", "brief"] },
    run: ({ world }, a) => { Object.assign(world.data, { name: a.name, brief: a.brief }, a.lang ? { lang: a.lang } : {}, Array.isArray(a.sources) ? { sources: a.sources.slice(0, 80) } : {}); world.changed("brief"); return text("brief saved" + (Array.isArray(a.sources) ? ` with ${a.sources.length} sources` : "")) } },
  { name: "add_check", roles: ["setup", "request"],
    description: "Add a test scenario: the steps a person takes (intent, inputs, which item in words) and what must be true afterwards.",
    input: { type: "object", properties: { name: { type: "string" }, steps: { type: "array", items: { type: "object", properties: { intent: { type: "string" }, inputs: { type: "object" }, item: { type: "string", description: "which item the step acts on, in words; empty if none" } }, required: ["intent"] } }, expect: { type: "array", items: { type: "string" } } }, required: ["name", "steps", "expect"] },
    run: ({ world }, a) => { const d = world.data; d.checks = d.checks.filter(c => c.name !== a.name); d.checks.push(a); world.changed("checks"); return text("check saved") } },
  { name: "remove_check", roles: ["setup", "request"],
    description: "Remove a test scenario by its name.",
    input: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    run: ({ world }, a) => { const d = world.data, n = d.checks.length; d.checks = d.checks.filter(c => c.name !== a.name); if (d.checks.length === n) return fail(`no check named "${a.name}". Existing: ${d.checks.map(c => c.name).join(", ") || "(none)"}`); world.changed("checks"); return text("check removed") } },
  { name: "set_reality", roles: ["setup", "request"],
    description: "Estimate how this idea would behave if built today with existing, shippable technology. Give one entry per intent: how each part of what that intent does would really be built (ordinary code, a model, an outside service, or not possible yet), how often it would go wrong and how late it would answer. The 'existing technology' switch makes the system behave like this, intent by intent.",
    input: { type: "object", properties: { summary: { type: "string" }, items: { type: "array", items: { type: "object", properties: { part: { type: "string" }, existing: { type: "string" }, effect: { type: "string" } }, required: ["part", "existing", "effect"] } },
      intents: { type: "array", items: { type: "object", properties: {
        intent: { type: "string", description: "the intent exactly as screens and timers send it" },
        parts: { type: "array", items: { type: "object", properties: {
          what: { type: "string", description: "one thing this intent does" },
          builtWith: { type: "string", enum: ["code", "model", "service", "not_yet"] },
          detail: { type: "string", description: "which rule, model, service or missing technology, and why" } }, required: ["what", "builtWith", "detail"] } },
        errorRate: { type: "number", description: "0–1, how often the shippable version gets this intent wrong" },
        delayMs: { type: "number", description: "how long the shippable version takes to answer" },
        mistakes: { type: "string", description: "how it typically goes wrong" } }, required: ["intent", "parts", "errorRate", "delayMs", "mistakes"] } },
      audioLatencyMs: { type: "number" }, leak: { type: "number" }, decisionDelayMs: { type: "number" }, errorRate: { type: "number" }, minIntervalSec: { type: "number" }, cpuNote: { type: "string" } },
      required: ["summary", "items", "intents", "audioLatencyMs", "leak", "decisionDelayMs", "errorRate", "minIntervalSec", "cpuNote"] },
    run: ({ world }, a) => { world.data.reality = a; world.changed("reality"); return text("reality estimate saved") } },
];

// The desktop app's conversation (role "chat"): the cloud model designs and plays, and never writes the code itself.
// It reaches the world through the hands above, and the rest of Kuron through these, which the app answers.
for (const h of HANDS) if (["overview", "query", "apply", "define_screen", "notify", "play_sounds", "shape_sound", "draw", "write_page", "set_stage", "set_timer", "write_brief", "add_check", "remove_check", "set_reality"].includes(h.name)) h.roles.push("chat", "shared");
// Role "shared": a stage someone else shared, opened apart (lib/app/server.js). Its designer has the stage's hands above,
// and of the app's hands only those that read the catalog, show the scene or ask the person.
export const VIEW_TYPES = ["screen", "flow", "timeline", "state", "structure", "field", "wave", "space", "table", "terminal", "code", "circuit"];
const appHand = (name, description, input, method) => ({ name, roles: ["chat"], description, input, run: async ({ app }, a) => (app ? app[method](a) : fail("this hand needs the kuron desktop app")) });
HANDS.push(
  appHand(
    "show_scene",
    "Show what you are playing on the stage, in the view types that fit the field (replaces the scene). Each view: {type, title?, data, note?}. type and data: " +
      'screen (the world\'s screens; no data) · flow {nodes:[{id,label,part?,state?}], edges:[{from,to,label?}]} · timeline {lanes:[name], events:[{at,from,to?,label}]} (to = a message between lanes) · state {states:[{id,label}], transitions:[{from,to,label}], current?} · structure {nodes:[{id,label,parent?}]} · field {rows?:[label], cols?:[label], values:[[number|null]], mark?:[[r,c]]} (null = hidden) · wave {series:[{name, points:[[x,y]]}]} · space {width,height, objects:[{id,x,y,w?,h?,r?,label?,color?}]} · table {columns:[...], rows:[[...]]} · terminal {lines:[{text, kind?:"in"|"out"|"err"}]} · code {panes:[{title, lines:[...], mark?:[index]}]} · circuit {wires:[label], gates:[{wire|wires,step,label}]}. ' +
      'data may instead be {"expr": a parts expression} (see parts_try): Kuron computes it from catalog parts, so the person can change a part\'s decisions on the stage without asking you. parts: the part refs the scene uses (shown as switchable chips). flow: the always-visible strip of steps {label, part?, state?}.',
    { type: "object", properties: { title: { type: "string" }, views: { type: "array", items: { type: "object", properties: { type: { type: "string", enum: VIEW_TYPES }, title: { type: "string" }, data: {}, note: { type: "string" } }, required: ["type"] } }, parts: { type: "array", items: { type: "string" } }, flow: { type: "array", items: { type: "object", properties: { label: { type: "string" }, part: { type: "string" }, state: { type: "string" } }, required: ["label"] } } }, required: ["title", "views"] },
    "showScene",
  ),
  appHand("parts_search", "Find catalog part families by words (any language), optionally in a field number. Put the person's own words and the field's names for the mechanism together in one query (e.g. \"残高が足りないときの引き落とし overdraft insufficient funds\"): either alone misses the right family about one time in three. Lines: id@version(params)->result {axis:option|...} — title.", { type: "object", properties: { query: { type: "string" }, field: { type: "string" }, limit: { type: "number" } }, required: ["query"] }, "partsSearch"),
  appHand("parts_describe", "A family (id@version): parameters, each axis with what its options mean, laws, examples. Or a concrete part id{axis=option}@version: its source and expected answers.", { type: "object", properties: { ref: { type: "string" } }, required: ["ref"] }, "partsDescribe"),
  appHand("parts_try", 'Run a combination of parts without writing code: a JSON constant, {"literal":any}, or ["part ref", argument, ...].', { type: "object", properties: { expr: {} }, required: ["expr"] }, "partsTry"),
  appHand(
    "parts_extend",
    "When no part does what the stage needs but the nearest family lacks only one choice: add that option. family (id@version, the latest), axis, option (new kebab-case name), meaning (one sentence), examples (2 to 4 {opt:{axis:option,...}, args:[...], expected:value}, on inputs where the new option answers differently from the others, with the other axes varied). The local model writes only the option; Kuron runs every concrete part, checks no existing option changed, and registers the next version. Short result, no code; on failure the problems, so refine the meaning or the examples.",
    { type: "object", properties: { family: { type: "string" }, axis: { type: "string" }, option: { type: "string" }, meaning: { type: "string" }, examples: { type: "array", items: { type: "object" } }, fragment: { type: "string" } }, required: ["family", "axis", "option", "meaning", "examples"] },
    "partsExtend",
  ),
  appHand("check_sources", "Look up where everything on the stage that carries meaning came from: screen parts, page elements that do something, stage bodies and the brief's rules, each with its from (said: the person's words quoted exactly, part: a catalog family, added: why). Quotes are looked up in what the person said in this conversation. Returns what has no source and what was quoted but never said; fix those (give the source, or mark it added: with why) before you end your turn.", { type: "object", properties: {} }, "checkSources"),
  appHand("report_missing", "Say what the idea needs that no hand can do yet (a capability kuron does not have), why it matters to the idea, and how you stand it in on the stage meanwhile. It is kept for the person and for kuron's growth; then go on with the rest of the idea.", { type: "object", properties: { what: { type: "string", description: "the capability, in general words (not this idea's names), e.g. 'make a picture from a photo'" }, why: { type: "string" }, standIn: { type: "string", description: "what the stage does instead for now" } }, required: ["what"] }, "reportMissing"),
  appHand("ask_person", "Ask the person one question with 2 to 4 short answers they can press (they may also write their own). Use it when a change the person made by hand in edit mode, or a request, leaves a decision that changes what the system does or who uses it. Your turn ends after you ask: the answer comes back as the person's next message.", { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" } } }, required: ["question", "options"] }, "askPerson"),
  appHand("delegate_checks", "The checks the person allowed for the open folder (name and command). Implementation jobs must name one; if there is none, ask the person to add one in the app.", { type: "object", properties: {} }, "delegateChecks"),
  appHand(
    "delegate_start",
    "Only after the person said to implement: hand one unit of implementation in the open folder to the local model. goal; parts (the catalog parts this job uses, id{axis=option}@version, up to 6: in JavaScript, Kuron adds their verified code to the first JavaScript file of the job as functions that the local model calls, and in another language the local model translates it, so name each part and say how its result is used instead of restating its rules); spec (in English: every other rule this job must satisfy, one line each, never only \"as the spec says\", and the decisions that the tests and the code do not already show — never restate code, the local model is given the regions and the context); files [{path, lines?: \"120-160\" the lines to rewrite as Read numbers them (preferred over copying text), replace?: exact existing text, create?: true}]; context (read-only, \"path\" or \"path:10-80\", such as the test that checks it, or the pages in .kuron/stage/ the job implements); tests (optional [{path, content}]: short test files you write for the rules the existing tests and the parts do not check; Kuron writes them as given and the local model never changes them; a check whose command holds {tests} runs exactly these files); check (a name from delegate_checks). One reply of the local model holds about 300 lines: when one check covers the whole change and it fits, make it one job with all its files and ranges; split larger work into jobs of one file each, started in the order they build on each other (jobs run one at a time in that order). A job whose check needs an unfinished job cannot pass, so give each job a check that covers only what is finished by then. Kuron runs the local model, applies the change, runs the check and hands failures back; you are told when a job needs you. parallel: true lets this job run alongside the others when it shares no file with them (a model that answers quickly, such as a Claude implementer, gains the most). Returns the job id.",
    { type: "object", properties: { goal: { type: "string" }, spec: { type: "string" }, files: { type: "array", items: { type: "object", properties: { path: { type: "string" }, lines: { type: "string" }, replace: { type: "string" }, create: { type: "boolean" } }, required: ["path"] } }, context: { type: "array", items: { type: "string" } }, tests: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } }, check: { type: "string" }, parts: { type: "array", items: { type: "string" } }, attempts: { type: "number" }, parallel: { type: "boolean" } }, required: ["goal", "spec", "files", "check"] },
    "delegateStart",
  ),
  appHand("delegate_update", "A new revision of a job's spec, goal, context, regions, parts or tests (a revision may also add files and tests) — also how to answer a job that needs you. A running job stops where it is and starts again on it. Kuron takes three revisions of a job at most; then stop it with delegate_stop and tell the person what still fails.", { type: "object", properties: { id: { type: "string" }, spec: { type: "string" }, goal: { type: "string" }, context: { type: "array", items: { type: "string" } }, files: { type: "array", items: { type: "object" } }, tests: { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } }, parts: { type: "array", items: { type: "string" } }, note: { type: "string" } }, required: ["id"] }, "delegateUpdate"),
  appHand("delegate_status", "A job's short status (state, attempt, what it needs).", { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, "delegateStatus"),
  appHand("delegate_diff", "The change a job made, as a unified diff — only when you must review the code.", { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, "delegateDiff"),
  appHand("delegate_stop", "Stop a running job; its files go back as they were.", { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, "delegateStop"),
  appHand("vision_frames", "Look at the latest key frames the screen recorder kept (only frames that changed; how many you may see depends on the person's routing setting). Each look costs image tokens: ask only when the text summaries are not enough.", { type: "object", properties: { count: { type: "number" } } }, "visionFrames"),
);

for (const h of HANDS) if (["show_scene", "parts_search", "parts_describe", "parts_try", "ask_person"].includes(h.name)) h.roles.push("shared");

// The web, for a model the person allowed to search that has no search of its own (a local model). "web" is not a role
// of its own: these hands join a turn's hands when the person turned web search on for that role (lib/web.js).
HANDS.push(
  { name: "web_search", roles: ["web"], description: "Search the web. Returns up to count (default 6, at most 10) results: title, address and a sentence or two from each. Read a page with web_fetch.", input: { type: "object", properties: { query: { type: "string" }, count: { type: "number" } }, required: ["query"] },
    run: async (_, a) => { const { webSearch, searchText } = await import("./web.js"); return text(searchText(await webSearch(a))) } },
  { name: "web_fetch", roles: ["web"], description: "Read one web page (http or https) as text, at most maxChars characters (default 12000, at most 40000). Pages on this computer or the local network are refused.", input: { type: "object", properties: { url: { type: "string" }, maxChars: { type: "number" } }, required: ["url"] },
    run: async (_, a) => { const { webFetch, pageText } = await import("./web.js"); return text(pageText(await webFetch(a))) } },
);

// Shape check against a hand's input schema: required fields and basic types, one level into arrays.
// It reports what is wrong in words and decides nothing else.
export function shapeProblems(schema, value, path = "input") {
  const out = [];
  const typeOf = v => Array.isArray(v) ? "array" : v === null ? "null" : typeof v;
  if (!schema || !schema.type) return out;
  const t = typeOf(value), want = schema.type === "integer" ? "number" : schema.type;
  if (t !== want) { out.push(`${path} must be ${want}, got ${t}`); return out }
  if (want === "object") {
    for (const k of schema.required || []) if (value[k] === undefined) out.push(`${path}.${k} is missing`);
    for (const [k, sub] of Object.entries(schema.properties || {})) if (value[k] !== undefined) out.push(...shapeProblems(sub, value[k], `${path}.${k}`));
  }
  if (want === "array" && schema.items) value.slice(0, 50).forEach((v, i) => out.push(...shapeProblems(schema.items, v, `${path}[${i}]`)));
  if (schema.enum && !schema.enum.includes(value)) out.push(`${path} must be one of ${schema.enum.join(", ")}`);
  return out;
}

export const handsFor = role => HANDS.filter(h => h.roles.includes(role));
export { facePart };
