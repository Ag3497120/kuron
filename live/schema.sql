-- kuron live: the data the server keeps (Cloudflare D1).
-- runs: one design run per GitHub account (the numeric GitHub user id). The idea text is not stored.
-- budget: money reserved and spent per day (UTC), in micro-dollars (1 USD = 1,000,000), so sums stay exact.
CREATE TABLE IF NOT EXISTS runs (
  gh_id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  status TEXT NOT NULL,
  finished_at TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_micros INTEGER
);

CREATE TABLE IF NOT EXISTS budget (
  day TEXT PRIMARY KEY,
  spent_micros INTEGER NOT NULL DEFAULT 0,
  reserved_micros INTEGER NOT NULL DEFAULT 0
);

-- try_usage: the try site's calls per visitor (a number made from their address) and day (UTC), against their own cap.
CREATE TABLE IF NOT EXISTS try_usage (
  gh_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  spent_micros INTEGER NOT NULL DEFAULT 0,
  reserved_micros INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (gh_id, day)
);

-- try_state: one note of the try site's: when Anthropic last said that the credits are used up (credits-out).
CREATE TABLE IF NOT EXISTS try_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- try_holds: the try site's calls under way, with what each holds back. A page closed in the middle of a call can end the
-- Worker before it settles; a hold older than ten minutes is given back (store.js, sweepHolds).
CREATE TABLE IF NOT EXISTS try_holds (
  id TEXT PRIMARY KEY,
  gh_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  micros INTEGER NOT NULL,
  at TEXT NOT NULL
);
