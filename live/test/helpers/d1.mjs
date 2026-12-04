// A stand-in for Cloudflare D1 over node:sqlite, for the kuron live tests only.
// It covers what the server uses: prepare(sql).bind(...).first()/run()/all(), and batch([...]) as one transaction.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

// D1 binds by position: ?1 takes the first value, ?2 the second (one value may be used several times), and plain ?
// marks take the values in order. node:sqlite gives anonymous values only to plain ? marks, so numbered parameters
// are renamed :p1, :p2, ... and bound by name. Binding more or fewer values than the statement uses is an error.
function prepared(db, sql, args) {
  const numbered = [...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1]));
  if (numbered.length > 0) {
    const count = Math.max(...numbered);
    if (args.length !== count) throw new Error(`Wrong number of parameter bindings for SQL query: ${args.length} given, ${count} used`);
    const named = Object.fromEntries([...new Set(numbered)].map((n) => ["p" + n, args[n - 1]]));
    return { stmt: db.prepare(sql.replace(/\?(\d+)/g, ":p$1")), values: [named] };
  }
  const count = (sql.match(/\?/g) ?? []).length;
  if (args.length !== count) throw new Error(`Wrong number of parameter bindings for SQL query: ${args.length} given, ${count} used`);
  return { stmt: db.prepare(sql), values: args };
}

export function makeD1(schemaPath) {
  const db = new DatabaseSync(":memory:");
  if (schemaPath) db.exec(readFileSync(schemaPath, "utf8"));
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    first: async (column) => {
      const { stmt, values } = prepared(db, sql, args);
      const got = stmt.get(...values);
      const row = got ? { ...got } : null; // D1 gives plain objects; node:sqlite rows have no prototype
      return column && row ? row[column] : row;
    },
    run: async () => {
      const { stmt, values } = prepared(db, sql, args);
      const r = stmt.run(...values);
      return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    all: async () => {
      const { stmt, values } = prepared(db, sql, args);
      return { success: true, results: stmt.all(...values).map((r) => ({ ...r })), meta: {} };
    },
  });
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    exec: async (sql) => (db.exec(sql), { count: 1 }),
  };
}

export const SCHEMA = new URL("../../schema.sql", import.meta.url).pathname;
