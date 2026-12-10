-- @id      infra.db.schema_004
-- @do      ajouter_statut_lecture
-- @role    donnee
-- @layer   infra
-- @human   Statut de lecture par tome (pile à lire / lu), à la MangaCollec.
ALTER TABLE items ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false;
