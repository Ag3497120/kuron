// Check: a part name that is not in the catalog says how a name is written.
import assert from "node:assert/strict";

const { catalog } = await import("../../lib/modules/catalog.js");
const { named } = await import("../../lib/modules/practice.js");
const good = "num.proportional-split{negative=floor-zero,allZero=reject,tie=first}@1";
const bad = good.replaceAll(",", ";");
const c = catalog();
assert.throws(() => named(c, bad), { message: "No concrete part " + bad + ": write family{axis=option,...}@version with the options separated by commas, as parts_describe shows it" });
assert.throws(() => named(c, "no.such-family@1"), { message: "No concrete part no.such-family@1: write family{axis=option,...}@version with the options separated by commas, as parts_describe shows it" });
const { F, choice } = named(c, good);
assert.equal(F.id, "num.proportional-split");
assert.equal(choice.length, F.axes.length);
console.log("named-error: ok");
