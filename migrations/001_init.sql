-- @id      infra.db.schema_001
-- @do      creer_schema_initial
-- @role    donnee
-- @layer   infra
-- @human   Schéma initial : comptes, tomes possédés/souhaités, prêts, cache de
--          métadonnées. Toute donnée de collection est rattachée à un user.

CREATE TABLE IF NOT EXISTS users (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE,
  pass_hash   TEXT NOT NULL,
  salt        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS items (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  isbn13        TEXT NOT NULL,
  series_title  TEXT NOT NULL DEFAULT '',
  volume_no     INTEGER,
  title         TEXT NOT NULL DEFAULT '',
  cover_url     TEXT NOT NULL DEFAULT '',
  summary       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'owned' CHECK (status IN ('owned','wanted')),
  release_date  DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Un même tome ne figure qu'une fois dans la collection d'un user.
  UNIQUE (user_id, isbn13)
);
CREATE INDEX IF NOT EXISTS items_user_idx ON items(user_id);

CREATE TABLE IF NOT EXISTS loans (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id       BIGINT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  borrower_name TEXT NOT NULL,
  lent_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  returned_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS loans_item_idx ON loans(item_id);

CREATE TABLE IF NOT EXISTS metadata_cache (
  isbn13     TEXT PRIMARY KEY,
  payload    JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
