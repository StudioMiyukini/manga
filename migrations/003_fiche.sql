-- @id      infra.db.schema_003
-- @do      ajouter_champs_fiche
-- @role    donnee
-- @layer   infra
-- @human   Enrichit la fiche d'un tome : éditeur et nombre de pages (la date de
--          parution réutilise release_date).
ALTER TABLE items ADD COLUMN IF NOT EXISTS publisher TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN IF NOT EXISTS pages INTEGER;
