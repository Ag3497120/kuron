// Check: a part call that is written wrongly says how to write it: a list argument goes in {"literal": ...}, options
// are separated by commas, and a wrong number of arguments names the parameters. A right call answers as before.
import assert from "node:assert/strict";

const { library, valueOf } = await import("../../lib/modules/library.js");
const db = library();
const P = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
assert.deepEqual(await valueOf(db, [P, 100, { literal: [2, 1] }]), [67, 33]);
await assert.rejects(valueOf(db, [P, 100, [2, 1]]), { message: 'Expected a part call ["family{axis=option,...}@version", argument, ...]; write a list or object argument as {"literal": ...}, for example {"literal": [2, 1]}' });
const bad = P.replaceAll(",", ";");
await assert.rejects(valueOf(db, [bad, 100, { literal: [2, 1] }]), { message: "Unknown part " + bad + ': a call names a concrete part family{axis=option,...}@version with its options separated by commas, as parts_describe shows it; a list of values is written {"literal": [...]}' });
await assert.rejects(valueOf(db, ["a", "b"]), { message: 'Unknown part a: a call names a concrete part family{axis=option,...}@version with its options separated by commas, as parts_describe shows it; a list of values is written {"literal": [...]}' });
await assert.rejects(valueOf(db, [P, 100]), { message: "Wrong number of arguments for " + P + ": it takes 2 (total, weights), not 1" });
await assert.rejects(valueOf(db, [P, 100, { literal: [2, 1] }, 3]), { message: "Wrong number of arguments for " + P + ": it takes 2 (total, weights), not 3" });
console.log("expr-errors: ok");
