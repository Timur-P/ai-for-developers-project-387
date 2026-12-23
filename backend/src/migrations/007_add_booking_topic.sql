ALTER TABLE bookings
  ADD COLUMN guest_topic TEXT CHECK (guest_topic IS NULL OR length(guest_topic) <= 200);
