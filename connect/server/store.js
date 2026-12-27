// The stages the connector keeps, in D1. Every question names the owner, so one person's id never opens another's stage.
import { WorldCore } from "../../lib/world-core.js";

export const LIMITS = { stages: 200, bytes: 1_800_000, waiting: 50 }; // a D1 row holds at most 2 MB
const bytes = (s) => new TextEncoder().encode(s).length;
const newId = () => { const a = crypto.getRandomValues(new Uint8Array(10)); return [...a].map((b) => b.toString(16).padStart(2, "0")).join(""); };

export async function listStages(db, owner) {
  const r = await db.prepare("SELECT id, name, created, updated FROM stages WHERE owner = ?1 ORDER BY updated DESC LIMIT ?2").bind(owner, LIMITS.stages).all();
  return r.results;
}

export async function newStage(db, owner, { name, idea = "", lang = "ja", tz = "" }, now) {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM stages WHERE owner = ?1").bind(owner).first();
  if (n.n >= LIMITS.stages) throw Error(`${LIMITS.stages} stages are kept already`);
  const world = new WorldCore();
  Object.assign(world.data, { name, idea, lang, ...(tz ? { tz } : {}) });
  const id = newId(), at = now.toISOString();
  await db.prepare("INSERT INTO stages (id, owner, name, data, version, created, updated) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)").bind(id, owner, name, JSON.stringify(world.data), at).run();
  return id;
}

export async function openStage(db, owner, id) {
  const row = await db.prepare("SELECT data, version FROM stages WHERE id = ?1 AND owner = ?2").bind(String(id || ""), owner).first();
  if (!row) throw Error(`no stage "${String(id).slice(0, 40)}"; list_stages names the ones there are`);
  return { world: new WorldCore(JSON.parse(row.data)), version: row.version };
}

// Runs work(world) on the stage as it is now and keeps what it changed. If another call kept a change meanwhile, the work
// is done again on the newer stage, so neither change is lost.
export async function withStage(db, owner, id, now, work) {
  for (let tries = 0; tries < 5; tries++) {
    const { world, version } = await openStage(db, owner, id);
    let changed = false;
    world.on(() => { changed = true; });
    const result = await work(world);
    if (!changed) return result;
    const data = JSON.stringify(world.data);
    if (bytes(data) > LIMITS.bytes) throw Error(`not kept: the stage would be larger than ${LIMITS.bytes / 1e6} MB; make its pages or lists smaller`);
    const r = await db.prepare("UPDATE stages SET data = ?3, name = ?4, version = version + 1, updated = ?5 WHERE id = ?1 AND owner = ?2 AND version = ?6")
      .bind(id, owner, data, world.data.name || "(no name)", now.toISOString(), version).run();
    if (r.meta.changes === 1) return result;
  }
  throw Error("not kept: the stage kept changing meanwhile; call again");
}

/* ---------- presses that wait for Claude ---------- */
export async function addWaiting(db, stage, event, now) {
  const n = await db.prepare("SELECT COUNT(*) AS n FROM waiting WHERE stage = ?1").bind(stage).first();
  if (n.n >= LIMITS.waiting) throw Error("too many presses wait already");
  await db.prepare("INSERT INTO waiting (stage, event, at) VALUES (?1, ?2, ?3)").bind(stage, JSON.stringify(event), now.toISOString()).run();
}
export async function listWaiting(db, stage) {
  const r = await db.prepare("SELECT id, event, at FROM waiting WHERE stage = ?1 ORDER BY id").bind(stage).all();
  return r.results.map((x) => ({ id: x.id, at: x.at, ...JSON.parse(x.event) }));
}
export async function dropWaiting(db, stage, ids) {
  for (const id of ids) await db.prepare("DELETE FROM waiting WHERE stage = ?1 AND id = ?2").bind(stage, Number(id)).run();
}
