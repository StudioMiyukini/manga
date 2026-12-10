-- Provenance des couvertures : d'ou aller chercher l'image d'un ISBN.
-- L'app ne sert plus jamais une image depuis un hote tiers ; elle publie
-- /covers/<isbn13>.jpg et le serveur telecharge a la premiere demande.
CREATE TABLE IF NOT EXISTS cover_sources (
  isbn13     TEXT PRIMARY KEY,
  url        TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Amorce : les fiches existantes portent deja l'URL distante dans cover_url.
-- On la deplace dans cover_sources avant de reecrire cover_url en URL locale,
-- sans quoi les couvertures deja connues seraient perdues.
INSERT INTO cover_sources(isbn13, url)
SELECT DISTINCT ON (isbn13) isbn13, cover_url
FROM items
WHERE cover_url LIKE 'https://%'
ORDER BY isbn13, id
ON CONFLICT (isbn13) DO NOTHING;

UPDATE items
SET cover_url = '/covers/' || isbn13 || '.jpg'
WHERE cover_url LIKE 'https://%'
  AND isbn13 ~ '^[0-9]{13}$';
