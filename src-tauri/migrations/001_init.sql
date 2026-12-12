-- Timestamps are Unix epoch milliseconds. Built-in presets are generated in code, not stored.
CREATE TABLE settings (
  key   TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE presets (
  id         TEXT PRIMARY KEY NOT NULL,
  name       TEXT NOT NULL,
  base       TEXT NOT NULL,
  opts_json  TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE lists (
  id              TEXT PRIMARY KEY NOT NULL,
  name            TEXT NOT NULL UNIQUE,
  preset_id       TEXT NOT NULL,
  output_dir      TEXT NOT NULL,
  created_at      INTEGER NOT NULL,
  redownload_next INTEGER NOT NULL DEFAULT 0 CHECK (redownload_next IN (0, 1)),
  last_synced_at  INTEGER
);

CREATE TABLE list_items (
  id             TEXT PRIMARY KEY NOT NULL,
  list_id        TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  url            TEXT NOT NULL,
  label          TEXT,
  position       INTEGER NOT NULL,
  name           TEXT,
  thumbnail      TEXT,
  total          INTEGER,
  recorded       INTEGER,
  last_synced_at INTEGER,
  UNIQUE (list_id, url)
);

CREATE TABLE history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL CHECK (kind IN ('video', 'music')),
  status      TEXT NOT NULL CHECK (status IN ('done', 'failed', 'interrupted')),
  url         TEXT NOT NULL,
  host        TEXT,
  title       TEXT,
  uploader    TEXT,
  thumbnail   TEXT,
  extractor   TEXT,
  video_id    TEXT,
  file_path   TEXT,
  size_bytes  INTEGER,
  preset_id   TEXT NOT NULL,
  list_id     TEXT,
  args_json   TEXT NOT NULL,
  error       TEXT,
  started_at  INTEGER,
  finished_at INTEGER NOT NULL
);

CREATE INDEX history_finished_at ON history (finished_at DESC);
