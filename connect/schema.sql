-- kuron connect: what the connector keeps (Cloudflare D1).
-- stages: one row per stage, the whole world as JSON. owner is the numeric GitHub user id. version goes up by one with
-- each change, so two calls at the same moment cannot overwrite each other (server/store.js).
CREATE TABLE IF NOT EXISTS stages (
  id TEXT PRIMARY KEY,
  owner INTEGER NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stages_owner ON stages (owner, updated);

-- waiting: presses made on the stage's page that no declared rule decides; Claude plays them when asked.
CREATE TABLE IF NOT EXISTS waiting (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stage TEXT NOT NULL,
  event TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS waiting_stage ON waiting (stage, id);
