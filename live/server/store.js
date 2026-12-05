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

export async function reserveBudget(db, { day, micros, dayCapMicros, totalCapMicros }) {
  const [, updateResult] = await db.batch([
    db.prepare("INSERT OR IGNORE INTO budget (day, spent_micros, reserved_micros) VALUES (?1, 0, 0)").bind(day),
    db.prepare("UPDATE budget SET reserved_micros = reserved_micros + ?2 WHERE day = ?1 AND spent_micros + reserved_micros + ?2 <= ?3 AND (SELECT SUM(spent_micros + reserved_micros) FROM budget) + ?2 <= ?4").bind(day, micros, dayCapMicros, totalCapMicros)
  ]);
  return updateResult.meta.changes === 1;
}

export async function settleBudget(db, { day, reservedMicros, spentMicros }) {
  await db.prepare("UPDATE budget SET reserved_micros = MAX(reserved_micros - ?2, 0), spent_micros = spent_micros + ?3 WHERE day = ?1").bind(day, reservedMicros, spentMicros).run();
}

export async function budgetStatus(db, day) {
  const row = await db.prepare("SELECT COALESCE(SUM(CASE WHEN day = ?1 THEN spent_micros END), 0) AS daySpent, COALESCE(SUM(CASE WHEN day = ?1 THEN reserved_micros END), 0) AS dayReserved, COALESCE(SUM(spent_micros), 0) AS totalSpent, COALESCE(SUM(reserved_micros), 0) AS totalReserved FROM budget").bind(day).first();
  return { daySpent: Number(row.daySpent), dayReserved: Number(row.dayReserved), totalSpent: Number(row.totalSpent), totalReserved: Number(row.totalReserved) };
}

// The try site: what each visitor (GitHub id) reserved and spent per day (UTC), in micro-dollars, against their own cap.
export async function reserveUser(db, { ghId, day, micros, capMicros }) {
  const [, updateResult] = await db.batch([
    db.prepare("INSERT OR IGNORE INTO try_usage (gh_id, day, spent_micros, reserved_micros, calls) VALUES (?1, ?2, 0, 0, 0)").bind(ghId, day),
    db.prepare("UPDATE try_usage SET reserved_micros = reserved_micros + ?3, calls = calls + 1 WHERE gh_id = ?1 AND day = ?2 AND spent_micros + reserved_micros + ?3 <= ?4").bind(ghId, day, micros, capMicros),
  ]);
  return updateResult.meta.changes === 1;
}

export async function settleUser(db, { ghId, day, reservedMicros, spentMicros }) {
  await db.prepare("UPDATE try_usage SET reserved_micros = MAX(reserved_micros - ?3, 0), spent_micros = spent_micros + ?4 WHERE gh_id = ?1 AND day = ?2").bind(ghId, day, reservedMicros, spentMicros).run();
}

export async function userStatus(db, ghId, day) {
  const row = await db.prepare("SELECT spent_micros, reserved_micros FROM try_usage WHERE gh_id = ?1 AND day = ?2").bind(ghId, day).first();
  return { spent: Number(row?.spent_micros || 0), reserved: Number(row?.reserved_micros || 0) };
}
