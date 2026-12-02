// Shared by the stage checks: the desktop app with fake-claude-stage.mjs as the designer, one turn that puts the stage
// together, then IMPLEMENT. Returns the folder, what the fake designer logged, and the app's state.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export async function stagedImplement(designer = "./fake-claude-stage.mjs") {
  const fake = fileURLToPath(new URL(designer, import.meta.url));
  chmodSync(fake, 0o755);
  const appDir = mkdtempSync(join(tmpdir(), "kuron-check-app-"));
  const folder = mkdtempSync(join(tmpdir(), "kuron-check-folder-"));
  const logFile = join(appDir, "fake.log");
  writeFileSync(logFile, "");
  process.env.KURON_APP_DIR = appDir;
  process.env.KURON_DELEGATE_DIR = join(appDir, "jobs");
  process.env.KURON_CLAUDE = fake;
  process.env.KURON_FAKE_LOG = logFile;
  const { serveApp } = await import("../../lib/app/server.js");
  const app = await serveApp({ port: 0, folder });
  const base = "http://127.0.0.1:" + app.port;
  const call = async (path, body) => (await fetch(base + path, { method: body ? "POST" : "GET", headers: { "x-kuron-token": app.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  const idle = async (turns) => {
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const s = await call("/api/app/state");
      if (!s.conversation?.busy && (s.conversation?.messages ?? []).filter((m) => m.role === "assistant").length >= turns) return s;
    }
    throw Error("the app did not finish the turn");
  };
  // The app reads the parts catalog right after it starts (about 5 s); this check runs in the same process.
  await new Promise((r) => setTimeout(r, 8000));
  try {
    // A model that does not exist: the job's local model fails at once, nothing heavy runs.
    await call("/api/app/settings", { localModel: "no-such-model-for-checks" });
    await call("/api/app/checks", { name: "unit", run: "node --check src/split.mjs", timeout: 30 });
    await call("/api/app/send", { text: "make it" });
    const staged = await idle(1);
    await call("/api/app/send", { text: "", implement: true });
    const after = await idle(2);
    return { folder, log: readFileSync(logFile, "utf8"), staged, after, cleanup: () => (app.close(), rmSync(appDir, { recursive: true, force: true }), rmSync(folder, { recursive: true, force: true })) };
  } catch (e) {
    app.close();
    throw e;
  }
}
