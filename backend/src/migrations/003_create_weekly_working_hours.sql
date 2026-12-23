CREATE TABLE weekly_working_hours (
  id TEXT PRIMARY KEY,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_minute INTEGER NOT NULL CHECK (start_minute >= 0),
  end_minute INTEGER NOT NULL CHECK (end_minute <= 1440),
  CHECK (start_minute < end_minute)
);

CREATE INDEX weekly_working_hours_order
  ON weekly_working_hours (weekday, start_minute, end_minute);
