-- @id      infra.db.schema_002
-- @do      ajouter_champ_auteur
-- @role    donnee
-- @layer   infra
-- @human   Ajoute l'auteur aux tomes, pour l'afficher et permettre la recherche
--          par auteur dans la collection.
ALTER TABLE items ADD COLUMN IF NOT EXISTS author TEXT NOT NULL DEFAULT '';
