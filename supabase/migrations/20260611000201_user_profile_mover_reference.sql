-- Mover-provided reference number, printed on the inventory PDF alongside
-- the shipper details. Free text, capped at 255 chars in the API layer.
ALTER TABLE user_profile
  ADD COLUMN IF NOT EXISTS mover_reference TEXT;
