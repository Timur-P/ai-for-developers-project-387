CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  meeting_type_id TEXT NOT NULL,
  meeting_type_name TEXT NOT NULL CHECK (length(meeting_type_name) BETWEEN 1 AND 100),
  meeting_type_description TEXT NOT NULL CHECK (length(meeting_type_description) BETWEEN 1 AND 2000),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  guest_name TEXT NOT NULL CHECK (length(guest_name) BETWEEN 1 AND 100),
  guest_phone TEXT NOT NULL,
  guest_email TEXT,
  guest_comment TEXT CHECK (guest_comment IS NULL OR length(guest_comment) <= 1000),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status = 'confirmed'),
  CHECK (starts_at < ends_at),
  FOREIGN KEY (meeting_type_id) REFERENCES meeting_types(id) ON DELETE RESTRICT
);

CREATE INDEX bookings_starts ON bookings (starts_at, id);
CREATE INDEX bookings_ends ON bookings (ends_at, starts_at, id);
CREATE INDEX bookings_meeting_type ON bookings (meeting_type_id);
CREATE INDEX bookings_overlap ON bookings (starts_at, ends_at);

CREATE TABLE idempotency_records (
  operation TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL CHECK (length(request_hash) = 64),
  booking_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (operation, key),
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE RESTRICT
);

CREATE TABLE confirmation_tokens (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  booking_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);

CREATE INDEX confirmation_tokens_booking ON confirmation_tokens (booking_id);
