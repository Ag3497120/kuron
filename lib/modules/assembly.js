import { isDeepStrictEqual } from "node:util";
import { compiler, library, valueOf } from "./library.js";
import { simulate } from "../build/verify.js";
import { compareScreen } from "../build/dom.js";
import { digest, object } from "../build/contract.js";

export function rehearsalKey(world) {
  return digest([world.brief, world.screens]);
}
export async function compileAssembly(plan, world, records, db = library()) {
  if (!object(plan) || !object(plan.actions) || !object(plan.screens))
    throw Error("Expected assembly.actions and assembly.screens");
  const sources = {},
    screens = {},
    probes = {},
    pins = {},
    dependencies = { actions: {}, screens: {} };
  const states = [{ ...world.values, ...world.collections }, ...records.flatMap((r) => [r.before, r.after])];
  const known = new Set(
    world.screens.flatMap((s) =>
      s.parts.flatMap((p) => [p.intent, ...(p.row || []).map((r) => r.intent)]).filter(Boolean),
    ),
  );
  for (const [name, def] of Object.entries(plan.actions)) {
    if (!known.has(name) || !object(def.set) || !Object.keys(def.set).length)
      throw Error("Unknown or empty action " + name);
    const c = compiler(db);
    const writes = Object.entries(def.set).map(
      ([key, v]) => "[" + JSON.stringify(key) + "]:(" + c.expression(v) + ")",
    );
    const code = c.source() + "\nreturn {...state," + writes.join(",") + "};";
    Object.assign(pins, c.pins());
    Object.defineProperty(dependencies.actions, name, { value: Object.keys(c.pins()), enumerable: true });
    for (const r of records.filter((r) => r.action === name)) {
      const actual = await simulate(code, r.before, r);
      if (!isDeepStrictEqual(actual, r.after))
        throw Error(
          "Assembly disagrees with rehearsal: " +
            JSON.stringify({ action: name, before: r.before, expected: r.after, actual }),
        );
    }
    if (!Array.isArray(def.probes) || !def.probes.length)
      throw Error("Give an independent input probe for " + name);
    const cases = [];
    for (const probe of def.probes) {
      if (!object(probe.before) || !object(probe.inputs)) throw Error("Invalid probe in " + name);
      const after = await simulate(code, probe.before, probe);
      cases.push({ ...probe, after, action: name, scene: "module probe: " + name });
    }
    Object.defineProperty(sources, name, { value: code, enumerable: true });
    Object.defineProperty(probes, name, { value: cases, enumerable: true });
  }
  for (const [name, parts] of Object.entries(plan.screens)) {
    const gold = world.screens.find((s) => s.name === name);
    if (!gold || !Array.isArray(parts) || !parts.length) throw Error("Unknown or empty screen " + name);
    const result = [],
      used = new Set();
    for (const expr of parts) {
      const c = compiler(db, { allowFields: false });
      c.expression(expr);
      Object.assign(pins, c.pins());
      for (const k of Object.keys(c.pins())) used.add(k);
      const part = await valueOf(db, expr);
      result.push(...(Array.isArray(part) ? part : [part]));
    }
    Object.defineProperty(dependencies.screens, name, { value: [...used], enumerable: true });
    const candidate = { ...gold, parts: result };
    const diff = await compareScreen(gold, candidate, states);
    if (diff) throw Error("Assembled DOM disagrees with rehearsal: " + JSON.stringify(diff));
    Object.defineProperty(screens, name, { value: candidate, enumerable: true });
  }
  const definitions = Object.fromEntries(
    Object.keys(pins).map((key) => {
      const { params, body, expr, tests } = db.get(key);
      return [key, { params, ...(expr ? { expr } : { operation: body }), example: tests[0] }];
    }),
  );
  return {
    schema: 1,
    plan,
    pins,
    dependencies,
    definitions,
    sources,
    screens,
    probes,
    reference: rehearsalKey(world),
  };
}
