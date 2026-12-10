-- @id      infra.db.schema_005
-- @do      ajouter_dessinateur
-- @role    donnee
-- @layer   infra
-- @human   Dessinateur (illustrateur) du tome, distinct de l'auteur/scénariste.
ALTER TABLE items ADD COLUMN IF NOT EXISTS illustrator TEXT NOT NULL DEFAULT '';
