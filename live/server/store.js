export async function claimRun(db, ghId, startedAt) {
  const result = await db.prepare("INSERT OR IGNORE INTO runs (gh_id, started_at, status) VALUES (?1, ?2, 'running')").bind(ghId, startedAt).run();
  return result.meta.changes === 1;
}

export async function releaseRun(db, ghId) {
  await db.prepare("DELETE FROM runs WHERE gh_id = ?1").bind(ghId).run();
}

export async function getRun(db, ghId) {
  return await db.prepare("SELECT * FROM runs WHERE gh_id = ?1").bind(ghId).first();
}

export async function finishRun(db, ghId, { status, inputTokens, outputTokens, costMicros, finishedAt }) {
  await db.prepare("UPDATE runs SET status = ?2, finished_at = ?3, input_tokens = ?4, output_tokens = ?5, cost_micros = ?6 WHERE gh_id = ?1").bind(ghId, status, finishedAt, inputTokens, outputTokens, costMicros).run();
}

// The site's ledger is counted from a day on (since, "YYYY-MM-DD"; "" counts all of it), so a new trial does not start
// with what an earlier one spent.
export async function reserveBudget(db, { day, micros, dayCapMicros, totalCapMicros, since = "" }) {
  const [, updateResult] = await db.batch([
    db.prepare("INSERT OR IGNORE INTO budget (day, spent_micros, reserved_micros) VALUES (?1, 0, 0)").bind(day),
    db.prepare("UPDATE budget SET reserved_micros = reserved_micros + ?2 WHERE day = ?1 AND spent_micros + reserved_micros + ?2 <= ?3 AND (SELECT SUM(spent_micros + reserved_micros) FROM budget WHERE day >= ?5) + ?2 <= ?4").bind(day, micros, dayCapMicros, totalCapMicros, since)
  ]);
  return updateResult.meta.changes === 1;
}

export async function settleBudget(db, { day, reservedMicros, spentMicros }) {
  await db.prepare("UPDATE budget SET reserved_micros = MAX(reserved_micros - ?2, 0), spent_micros = spent_micros + ?3 WHERE day = ?1").bind(day, reservedMicros, spentMicros).run();
}

export async function budgetStatus(db, day, since = "") {
  const row = await db.prepare("SELECT COALESCE(SUM(CASE WHEN day = ?1 THEN spent_micros END), 0) AS daySpent, COALESCE(SUM(CASE WHEN day = ?1 THEN reserved_micros END), 0) AS dayReserved, COALESCE(SUM(spent_micros), 0) AS totalSpent, COALESCE(SUM(reserved_micros), 0) AS totalReserved FROM budget WHERE day >= ?2").bind(day, since).first();
  return { daySpent: Number(row.daySpent), dayReserved: Number(row.dayReserved), totalSpent: Number(row.totalSpent), totalReserved: Number(row.totalReserved) };
}

// The try site: what each visitor reserved and spent per day (UTC), in micro-dollars, against their own cap for the whole
// trial (the days from since on). gh_id holds the visitor's number (region.js); the name is from when it was a GitHub id.
export async function reserveUser(db, { ghId, day, since = "", micros, capMicros }) {
  const [, updateResult] = await db.batch([
    db.prepare("INSERT OR IGNORE INTO try_usage (gh_id, day, spent_micros, reserved_micros, calls) VALUES (?1, ?2, 0, 0, 0)").bind(ghId, day),
    db.prepare("UPDATE try_usage SET reserved_micros = reserved_micros + ?3, calls = calls + 1 WHERE gh_id = ?1 AND day = ?2 AND (SELECT SUM(spent_micros + reserved_micros) FROM try_usage WHERE gh_id = ?1 AND day >= ?5) + ?3 <= ?4").bind(ghId, day, micros, capMicros, since),
  ]);
  return updateResult.meta.changes === 1;
}

export async function settleUser(db, { ghId, day, reservedMicros, spentMicros }) {
  await db.prepare("UPDATE try_usage SET reserved_micros = MAX(reserved_micros - ?3, 0), spent_micros = spent_micros + ?4 WHERE gh_id = ?1 AND day = ?2").bind(ghId, day, reservedMicros, spentMicros).run();
}

export async function userStatus(db, ghId, since = "") {
  const row = await db.prepare("SELECT COALESCE(SUM(spent_micros), 0) AS spent, COALESCE(SUM(reserved_micros), 0) AS reserved FROM try_usage WHERE gh_id = ?1 AND day >= ?2").bind(ghId, since).first();
  return { spent: Number(row.spent), reserved: Number(row.reserved) };
}

// Anthropic said the credits are used up: remembered for half an hour, then one call may find out whether there are more.
const OUT_MS = 30 * 60000;
export async function markCreditsOut(db, now) {
  await db.prepare("INSERT OR REPLACE INTO try_state (key, value) VALUES ('credits-out', ?1)").bind(now.toISOString()).run();
}
export async function creditsOut(db, now) {
  const row = await db.prepare("SELECT value FROM try_state WHERE key = ?1").bind("credits-out").first();
  return Boolean(row) && now.getTime() - Date.parse(row.value) < OUT_MS;
}

// A call under way is written down with what it holds. Settling takes the note away; one left behind (the visitor closed
// the page and the Worker ended with it) is given back after ten minutes, longer than any call takes. What such a call
// really cost is not known here; Anthropic's own balance still ends the trial (markCreditsOut).
const HOLD_MS = 10 * 60000;
export async function holdCall(db, { id, ghId, day, micros, now }) {
  await db.prepare("INSERT INTO try_holds (id, gh_id, day, micros, at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(id, ghId, day, micros, now.toISOString()).run();
}
// Settles a call once: a hold already given back is not given back again, but what the call cost still counts.
export async function endCall(db, { id, ghId, day, micros, spentMicros }) {
  const gone = await db.prepare("DELETE FROM try_holds WHERE id = ?1").bind(id).run();
  const back = gone.meta.changes === 1 ? micros : 0;
  await settleBudget(db, { day, reservedMicros: back, spentMicros });
  await settleUser(db, { ghId, day, reservedMicros: back, spentMicros });
}
export async function sweepHolds(db, now) {
  const old = await db.prepare("SELECT id, gh_id, day, micros FROM try_holds WHERE at < ?1 LIMIT 50").bind(new Date(now.getTime() - HOLD_MS).toISOString()).all();
  for (const h of old.results || []) await endCall(db, { id: h.id, ghId: h.gh_id, day: h.day, micros: h.micros, spentMicros: 0 });
}
