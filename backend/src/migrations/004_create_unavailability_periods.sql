CREATE TABLE unavailability_periods (
  id TEXT PRIMARY KEY,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  CHECK (starts_at < ends_at)
);

CREATE INDEX unavailability_periods_order
  ON unavailability_periods (starts_at, ends_at);
