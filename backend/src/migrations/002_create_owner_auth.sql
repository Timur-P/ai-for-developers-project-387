CREATE TABLE owner_sessions (
  id_hash TEXT PRIMARY KEY CHECK (length(id_hash) = 64),
  created_at INTEGER NOT NULL,
  absolute_expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  CHECK (absolute_expires_at > created_at)
);

CREATE INDEX owner_sessions_expiry
  ON owner_sessions (absolute_expires_at, last_seen_at);

CREATE TABLE owner_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  time_zone TEXT NOT NULL,
  password_hash TEXT,
  updated_at INTEGER NOT NULL
);

INSERT INTO owner_settings (id, time_zone, password_hash, updated_at)
VALUES (1, 'UTC', NULL, 0);
