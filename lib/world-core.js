// The world a kuron system lives in. It stores whatever the LLM decides to keep and knows nothing about
// any idea: collections of items, single values, screens, timers, the system's brief, checks, the
// reality estimate and what the sound output is doing. Plain JavaScript, so a browser keeps a world too (the try site);
// lib/world.js adds keeping it in a file.
// tz: the time zone the stage was made in; its moves read the time there, so it replays the same on any machine
const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" } catch { return "UTC" } };
export const emptyWorld = () => ({ name: "", idea: "", brief: "", lang: "ja", tz: zone(), values: {}, collections: {}, screens: [], timers: [], checks: [], reality: null, output: { sounds: [], bands: [] }, nextId: 1 });
const clone = x => JSON.parse(JSON.stringify(x));

// What one turn changes in a world, so that a turn that fails can be taken back. around() runs one of the turn's hands
// and notes which parts of the world it changed (a value, a collection, the screens…); undo() puts those parts back as
// they were before the turn. Others may work on the same world meanwhile (the designer, the person's hand): a part they
// changed after the turn is theirs and stays. undo() says how many parts it put back, and how many it left to others.
export function keepTrack(world) {
  const parts = () => {
    const out = new Map();
    for (const [k, v] of Object.entries(world.data)) {
      if (k === "values" || k === "collections") for (const [name, x] of Object.entries(v || {})) out.set(JSON.stringify([k, name]), JSON.stringify(x));
      else out.set(JSON.stringify([k]), JSON.stringify(v));
    }
    return out;
  };
  const mine = new Map(); // part → { was, now }, each as JSON (undefined: not there)
  return {
    around(run) {
      const before = parts();
      try { return run() } finally {
        const after = parts();
        for (const k of new Set([...before.keys(), ...after.keys()])) {
          const was = before.get(k), now = after.get(k), seen = mine.get(k);
          if (was !== now) mine.set(k, { was: seen && seen.now === was ? seen.was : was, now });
        }
      }
    },
    undo() {
      const at = parts();
      let back = 0, left = 0;
      for (const [k, { was, now }] of mine) {
        if (was === now) continue;
        if (at.get(k) !== now) { left++; continue }
        const path = JSON.parse(k), name = path.pop(), home = path.length ? world.data[path[0]] : world.data;
        if (was === undefined) delete home[name]; else home[name] = JSON.parse(was);
        back++;
      }
      mine.clear();
      if (back) world.changed("state");
      return { back, left };
    },
  };
}

export class WorldCore {
  // persist: called after each change (a file, a browser's storage); none keeps the world in memory only
  constructor(data = null, persist = null) {
    this.data = data ? { ...emptyWorld(), ...clone(data) } : emptyWorld();
    this.listeners = new Set(); this.persist = persist;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  changed(what) {
    for (const f of this.listeners) f(what);
    if (this.persist) this.persist(this.data);
  }
  copy() { return new WorldCore(this.data) }

  // What the face draws from: values and collections side by side, plus what the sound output plays.
  view() { return { ...clone(this.data.values), ...clone(this.data.collections), __sounds: clone(this.data.output.sounds), __bands: clone(this.data.output.bands) } }

  overview({ samples = 2 } = {}) {
    const d = this.data;
    return {
      name: d.name, brief: d.brief, values: d.values,
      collections: Object.fromEntries(Object.entries(d.collections).map(([k, v]) => [k, {
        count: v.length, properties: [...new Set(v.flatMap(x => Object.keys(x)))], sample: v.slice(-samples) }])),
      screens: d.screens.map(s => ({ name: s.name, device: s.device, intents: [...new Set(s.parts.flatMap(p => [p.intent, ...(p.row || []).map(r => r.intent)]).filter(Boolean))] })),
      timers: d.timers, output: d.output,
      checks: d.checks.map(c => ({ name: c.name, steps: c.steps, expect: c.expect })),
      // the tables kept with probe_moves (keep): replayed by kuron after every write_moves
      ...(d.probes?.length ? { tables: d.probes.map(t => ({ name: t.name, presses: (t.presses || []).map(p => p.intent) })) } : {}),
    };
  }

  query({ collection, where = null, ids = null, limit = 50 }) {
    const list = this.data.collections[collection];
    if (!list) throw new Error(`no collection "${collection}". Existing: ${Object.keys(this.data.collections).join(", ") || "(none)"}`);
    let items = list;
    if (ids && ids.length) items = items.filter(x => ids.includes(x.id));
    if (where && typeof where === "object") items = items.filter(x => Object.entries(where).every(([k, v]) => JSON.stringify(x[k]) === JSON.stringify(v) || String(x[k]) === String(v)));
    return items.slice(0, Math.max(1, Math.min(500, limit)));
  }

  // One batch of changes. Every problem is reported back in words; nothing is guessed.
  apply({ changes = [], values = null }) {
    const d = this.data, done = [], problems = [];
    // A batch of updates (each) can look up a whole collection in linear time.
    const indexes = new Map();
    const index = (list) => {
      if (!indexes.has(list)) indexes.set(list, new Map(list.map((x) => [x.id, x])));
      return indexes.get(list);
    };
    for (const [i, c] of changes.entries()) {
      const where = `change ${i + 1} (${c.op} ${c.collection || ""})`;
      if (!c.collection) { problems.push(where + ": collection is missing"); continue }
      // a collection comes into being only by adding to it, and never under the name of a value (the face reads both by name)
      if (!d.collections[c.collection]) {
        if (c.op !== "add") { problems.push(where + `: there is no collection "${c.collection}"${d.values[c.collection] !== undefined ? " (that name is a value: set it with values, or with the hand that wrote it)" : ""}`); continue }
        if (d.values[c.collection] !== undefined) { problems.push(where + `: "${c.collection}" is already the name of a value; use another name`); continue }
      }
      const list = d.collections[c.collection] ||= [];
      if (c.op === "add") {
        if (!c.item || typeof c.item !== "object" || Array.isArray(c.item)) { problems.push(where + ": item must be an object"); continue }
        const ids = index(list);
        let id = c.item.id == null ? "" : String(c.item.id);
        if (!id || ids.has(id)) {
          // Explicit ids and imported/recorded rows can be ahead of the automatic counter.
          do {
            if (!Number.isSafeInteger(d.nextId) || d.nextId < 1) d.nextId = 1;
            id = "i" + d.nextId++;
          } while (ids.has(id));
        }
        const item = { ...c.item, id };
        list.push(item); ids.set(id, item); done.push({ op: "add", collection: c.collection, id: item.id });
      } else if (c.op === "update") {
        const it = changes.length > 1 ? index(list).get(c.id) : list.find(x => x.id === c.id);
        if (!it) { problems.push(where + `: no item with id "${c.id}"`); continue }
        if (!c.set || typeof c.set !== "object" || Array.isArray(c.set)) { problems.push(where + ": set must be an object"); continue }
        Object.assign(it, c.set, { id: it.id }); done.push({ op: "update", collection: c.collection, id: it.id });
      } else if (c.op === "remove") {
        const n = list.length; d.collections[c.collection] = list.filter(x => x.id !== c.id);
        if (d.collections[c.collection].length === n) problems.push(where + `: no item with id "${c.id}"`); else done.push({ op: "remove", collection: c.collection, id: c.id });
      } else if (c.op === "order") {
        if (!Array.isArray(c.ids)) { problems.push(where + ": ids must list the item ids in the new order"); continue }
        const unknown = c.ids.filter(id => !index(list).has(id));
        if (unknown.length) { problems.push(where + `: no item with id ${unknown.map(x => `"${x}"`).join(", ")}; nothing was reordered`); continue }
        const pos = new Map(c.ids.map((id, k) => [id, k]));
        list.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9)); done.push({ op: "order", collection: c.collection });
      } else problems.push(where + ': op must be "add", "update", "remove" or "order"');
    }
    if (values && typeof values === "object") for (const [k, v] of Object.entries(values)) { if (d.collections[k]) { problems.push(`value "${k}": that name is a collection; use another name`); continue }
      // a 3D scene (set_scene) is not overwritten by a plain value: that name is taken; set_scene changes the scene
      const old = d.values[k];
      if (old && typeof old === "object" && !Array.isArray(old) && ["medium", "ground", "shapes", "objects", "people", "camera"].some((f) => f in old) && (v === null || typeof v !== "object")) { problems.push(`value "${k}" holds the 3D scene shown by a scene part; use another name for this value (set_scene changes the scene)`); continue }
      d.values[k] = v; done.push({ op: "value", name: k }) }
    if (done.length) this.changed("state");
    return { done, problems };
  }
}
