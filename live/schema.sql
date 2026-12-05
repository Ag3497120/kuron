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

-- try_usage: the try site's calls per GitHub account and day (UTC), against each visitor's own daily cap.
CREATE TABLE IF NOT EXISTS try_usage (
  gh_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  spent_micros INTEGER NOT NULL DEFAULT 0,
  reserved_micros INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (gh_id, day)
);
