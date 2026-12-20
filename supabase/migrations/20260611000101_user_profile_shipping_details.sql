-- Shipping details printed on every page of the inventory PDF: the owner's
-- full name and the from/to addresses. Owner-editable from the itinerary
-- page next to the Download PDF action. Plain text, capped in the API layer
-- (~120 chars name, ~500 chars per address).
--
-- Structure only — no row data is read or modified.

ALTER TABLE user_profile
  ADD COLUMN IF NOT EXISTS full_name TEXT,
  ADD COLUMN IF NOT EXISTS from_address TEXT,
  ADD COLUMN IF NOT EXISTS to_address TEXT;
