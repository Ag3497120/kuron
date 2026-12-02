// Check: when the designer starts a job, Kuron compares the catalog parts the stage uses (the scene's parts and the
// parts of its flow) with the parts the folder's jobs carry, and says which ones no job carries yet.
import assert from "node:assert/strict";
import { stagedImplement } from "./stage-app.mjs";

const P2 = "k.bill.tier-rate{rate=graduated,negative=reject,quantity=none,empty=reject,round=half-even,failure=error}@1";
const r = await stagedImplement();
try {
  const start = r.log.split("\n").find((l) => l.startsWith("START: ")) ?? "";
  assert.ok(start.includes('"id"'), "the job started: " + start.slice(0, 300));
  const reply = JSON.parse(start.slice("START: ".length));
  assert.equal(reply.notice, "The stage uses catalog parts that no job carries yet: " + P2 + ". Give each to the job that implements it (parts), or tell the person why it is not used.");
  console.log("stage-parts: ok");
} finally {
  r.cleanup();
}
process.exit(0);
