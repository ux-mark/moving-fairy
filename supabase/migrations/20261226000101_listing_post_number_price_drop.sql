-- ============================================================
-- listing: post number + price before a drop
--
-- post_number     INTEGER NULL  — the seller's own stable number for a
--                                 listing ("#12"), printed in Craigslist and
--                                 Marketplace posts and burnt into the
--                                 Marketplace photos so buyers can say which
--                                 items they want. Never reused or shifted when
--                                 something sells, so a post already up stays
--                                 right.
-- previous_price  NUMERIC NULL  — the highest price before the latest drop.
--                                 Set when the asking price is lowered, cleared
--                                 when it is raised back or removed. Shown as
--                                 "Was $50" beside the price.
--
-- Idempotent, like the migrations before it.
-- ============================================================

ALTER TABLE listing ADD COLUMN IF NOT EXISTS post_number INTEGER NULL;
ALTER TABLE listing ADD COLUMN IF NOT EXISTS previous_price NUMERIC(10, 2) NULL;

-- Back-fill: number each seller's listings in the order they were created.
WITH numbered AS (
  SELECT id,
         row_number() OVER (PARTITION BY user_profile_id ORDER BY created_at, id) AS n
    FROM listing
)
UPDATE listing
   SET post_number = numbered.n
  FROM numbered
 WHERE listing.id = numbered.id
   AND listing.post_number IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS listing_user_profile_post_number_idx
  ON listing (user_profile_id, post_number);
