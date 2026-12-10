-- @id      infra.db.schema_007
-- @do      creer_catalogue_local
-- @role    donnee
-- @layer   infra
-- @human   Le catalogue que l'app se constitue elle-meme. Chaque recherche
--          d'utilisateur y depose ce qu'elle a trouve : la base apprend, et une
--          recherche deja faite repond sans sortir de la machine — y compris
--          quand la BnF est en panne, ce qui arrive.
CREATE TABLE IF NOT EXISTS catalog (
  isbn13       TEXT PRIMARY KEY,
  series_title TEXT NOT NULL DEFAULT '',
  volume_no    INTEGER,
  title        TEXT NOT NULL DEFAULT '',
  author       TEXT NOT NULL DEFAULT '',
  release_date TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT '',
  seen_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Recherche par serie, par titre et par auteur : l'index trigramme rend le
-- « contient » rapide, la ou un LIKE '%...%' ferait un balayage complet.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS catalog_series_trgm ON catalog USING gin (series_title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS catalog_title_trgm  ON catalog USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS catalog_author_trgm ON catalog USING gin (author gin_trgm_ops);
CREATE INDEX IF NOT EXISTS catalog_series_vol  ON catalog (series_title, volume_no);

-- Amorce : les tomes deja possedes font partie du catalogue connu.
INSERT INTO catalog(isbn13, series_title, volume_no, title, author, release_date, source)
SELECT DISTINCT ON (isbn13) isbn13, series_title, volume_no, title, author,
       COALESCE(release_date::text, ''), 'collection'
FROM items
ORDER BY isbn13, id
ON CONFLICT (isbn13) DO NOTHING;
