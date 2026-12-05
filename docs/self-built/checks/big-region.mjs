// Check (delegate): a region may be cut from a large file. A file of 300,000 characters takes a job by lines or by replace
// (it was refused before, even though only the region goes to the model); written back whole it is still refused as too
// long; a file over 5 MB is refused with its size. parallel reaches the job.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const D = await import("../../lib/delegate.js");
const repo = mkdtempSync(join(tmpdir(), "kuron-check-big-"));
try {
  mkdirSync(join(repo, ".kuron"));
  writeFileSync(join(repo, ".kuron", "checks.json"), JSON.stringify({ checks: { unit: { run: "true", timeoutSec: 10 } } }));
  const lines = Array.from({ length: 6000 }, (_, i) => `export const v${i} = ${i}; // ${"x".repeat(36)}`);
  writeFileSync(join(repo, "big.js"), lines.join("\n") + "\n");
  writeFileSync(join(repo, "huge.js"), "x".repeat(5_000_001));
  const base = { repo, goal: "g", spec: "s", check: "unit" };
  const byLines = D.validate({ ...base, files: [{ path: "big.js", lines: "100-120" }] });
  assert.equal(byLines.files[0].mode, "region");
  assert.ok(byLines.files[0].region.startsWith("export const v99 = 99;"), "the region from the large file");
  const byReplace = D.validate({ ...base, files: [{ path: "big.js", replace: "export const v4000 = 4000;" }] });
  assert.equal(byReplace.files[0].mode, "region");
  assert.throws(() => D.validate({ ...base, files: [{ path: "big.js" }] }), /too long for the local model to write back whole/);
  assert.throws(() => D.validate({ ...base, files: [{ path: "huge.js", lines: "1-1" }] }), /5\.0 MB, larger than kuron edits \(5 MB\)/);
  assert.equal(D.validate({ ...base, files: [{ path: "big.js", lines: "1-2" }], parallel: true }).parallel, true);
  console.log("big-region: ok");
} finally {
  rmSync(repo, { recursive: true, force: true });
}
