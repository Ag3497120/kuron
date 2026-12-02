// Helpers for the checks a person allowed in this repository (written by the designer, kept out of kuron's code).
// Each check builds a throwaway repository and a throwaway jobs folder, the way test/delegate.test.js does.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const stub = "export function add(a, b) {\n  return 0;\n}\n";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function repo() {
  const jobs = mkdtempSync(join(tmpdir(), "kuron-check-jobs-"));
  process.env.KURON_DELEGATE_DIR = jobs;
  const d = mkdtempSync(join(tmpdir(), "kuron-check-repo-"));
  mkdirSync(join(d, "src"));
  mkdirSync(join(d, "test"));
  writeFileSync(join(d, "src", "calc.mjs"), "// calculator\n" + stub);
  writeFileSync(join(d, "check.mjs"), 'import { add } from "./src/calc.mjs";\nif (add(2, 3) !== 5) { console.error("AssertionError: add(2, 3) gave " + add(2, 3) + ", expected 5"); process.exit(1); }\n');
  const cleanup = () => {
    rmSync(d, { recursive: true, force: true });
    rmSync(jobs, { recursive: true, force: true });
  };
  return { d, jobs, cleanup };
}

export const answer = (body) => ({ reply: { files: [{ path: "src/calc.mjs", content: "export function add(a, b) {\n  " + body + "\n}\n" }] }, tokens: { in: 10, out: 5 } });

// The tool descriptions as they were before these changes, so a check can tell an intended change from an accident.
export const shape = (list) => list.map((t) => ({ name: t.name, ...(t.roles ? { roles: t.roles } : {}), description: t.description, input: t.input }));

export const TESTS_SCHEMA = { type: "array", items: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } };
