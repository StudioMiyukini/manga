/*
 * @id      domain.catalogue
 * @do      constituer_catalogue_local
 * @role    donnee
 * @layer   domain
 * @human   Le catalogue que l'app se constitue au fil des recherches. Chaque
 *          recherche d'utilisateur dépose ce qu'elle a trouvé dans la table
 *          `catalog` : la base apprend toute seule, et une recherche déjà faite
 *          répond depuis la machine — instantanément, et même quand la source
 *          distante est en panne (la BnF répond 500 plus souvent qu'on ne
 *          voudrait). On ne remplace pas la source distante : on la double.
 */
import { ilike, or, sql } from 'drizzle-orm';
import { query } from './db.ts';
import { getDb, schema } from './db/client.ts';
import { searchCatalog, type SearchHit } from './metadata.ts';
import { prewarmCovers, rememberSources } from './covers.ts';

/** @id domain.catalogue.remember @do enregistrer_resultats @role donnee @layer domain
 *  @human Dépose des résultats de recherche dans le catalogue local. Une entrée
 *         déjà connue est complétée, jamais appauvrie : une source qui ne
 *         connaît pas le n° de tome ne doit pas effacer celui qu'on avait. */
export async function rememberHits(hits: readonly SearchHit[]): Promise<number> {
  const propres = hits.filter(h => /^[0-9]{13}$/.test(h.isbn13));
  if (!propres.length) return 0;
  // Dédoublonné : ON CONFLICT DO UPDATE refuse de toucher deux fois la même
  // ligne dans une seule commande.
  const parIsbn = new Map(propres.map(h => [h.isbn13, h]));
  const l = [...parIsbn.values()];
  const r = await query(
    `INSERT INTO catalog(isbn13, series_title, volume_no, title, author, release_date, source)
     SELECT * FROM unnest($1::text[], $2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[])
     ON CONFLICT (isbn13) DO UPDATE SET
       series_title = COALESCE(NULLIF(EXCLUDED.series_title, ''), catalog.series_title),
       volume_no    = COALESCE(EXCLUDED.volume_no, catalog.volume_no),
       title        = COALESCE(NULLIF(EXCLUDED.title, ''), catalog.title),
       author       = COALESCE(NULLIF(EXCLUDED.author, ''), catalog.author),
       release_date = COALESCE(NULLIF(EXCLUDED.release_date, ''), catalog.release_date),
       seen_at      = now()
     RETURNING (xmax = 0) AS insere`,
    [
      l.map(h => h.isbn13),
      l.map(h => h.seriesTitle || ''),
      l.map(h => h.volumeNo),
      l.map(h => h.title || ''),
      l.map(h => h.author || ''),
      l.map(h => h.date || ''),
      l.map(() => 'recherche'),
    ]);
  // rowCount compterait aussi les lignes seulement completees : on veut le
  // nombre de tomes REELLEMENT nouveaux, sinon la sortie d'amorcage ment.
  return (r.rows as Array<{ insere: boolean }>).filter(x => x.insere).length;
}

/** @id domain.catalogue.search @do rechercher_en_local @role donnee @layer domain
 *  @human Ce que le catalogue local sait déjà d'une requête. Réponse immédiate,
 *         sans réseau. La couverture n'est pas stockée ici : elle est déduite de
 *         l'ISBN, puisque toutes les images passent par /covers/<isbn>.jpg. */
export async function searchLocal(q: string, limit = 40): Promise<SearchHit[]> {
  const motif = `%${q.trim()}%`;
  const r = await getDb().select({
    isbn13: schema.catalog.isbn13,
    series_title: schema.catalog.seriesTitle,
    volume_no: schema.catalog.volumeNo,
    title: schema.catalog.title,
    author: schema.catalog.author,
    release_date: schema.catalog.releaseDate,
  }).from(schema.catalog)
    .where(or(
      ilike(schema.catalog.seriesTitle, motif),
      ilike(schema.catalog.title, motif),
      ilike(schema.catalog.author, motif),
    ))
    .orderBy(schema.catalog.seriesTitle, sql`${schema.catalog.volumeNo} NULLS LAST`)
    .limit(limit);
  return r.map(x => ({
    isbn13: x.isbn13,
    title: x.title,
    seriesTitle: x.series_title,
    volumeNo: x.volume_no,
    author: x.author,
    date: x.release_date,
    coverUrl: '',
  }));
}

/** @id domain.catalogue.searchAndFeed @do chercher_et_nourrir @role donnee @layer domain
 *  @human La recherche que les routes utilisent. Elle interroge la source
 *         distante ET le catalogue local, fusionne, et rend au catalogue ce que
 *         la source vient de livrer. Concrètement : la première recherche d'une
 *         série coûte un aller-retour, les suivantes sont servies de la machine
 *         même si la source est muette — et la couverture est déjà là. */
export async function searchAndFeed(
  q: string,
  lang: 'fr' | 'all' = 'fr',
  // L'app n'attend pas l'écriture : nourrir la base ne doit pas ralentir celui
  // qui a lancé la recherche. L'amorçage, lui, attend — sinon il compte ce que
  // la base contenait avant que ses propres écritures ne soient arrivées, et
  // annonce « +0 » sur une série qu'il vient pourtant d'apprendre.
  opts: { attendreEcriture?: boolean } = {},
): Promise<SearchHit[]> {
  const [premiers, locaux] = await Promise.all([
    searchCatalog(q, lang).catch(() => [] as SearchHit[]),
    searchLocal(q).catch(() => [] as SearchHit[]),
  ]);
  let distants = premiers;

  // La BnF est la bonne source pour les éditions FR, mais elle tombe : elle a
  // été purement injoignable pendant l'amorçage du catalogue. Quand elle ne rend
  // rien, on demande à Google plutôt que d'annoncer « aucun résultat » — même
  // raisonnement que pour les couvertures, une source unique ne suffit pas.
  if (!distants.length && lang === 'fr') {
    distants = await searchCatalog(q, 'all').catch(() => [] as SearchHit[]);
  }

  if (distants.length) {
    const ecritures = Promise.all([
      rememberHits(distants).catch(() => 0),
      rememberSources(distants.map(h => ({ isbn13: h.isbn13, url: h.coverUrl }))).catch(() => {}),
    ]);
    if (opts.attendreEcriture) await ecritures; else void ecritures.catch(() => {});
  }

  const vus = new Set(distants.map(h => h.isbn13));
  const fusion = [...distants, ...locaux.filter(h => !vus.has(h.isbn13))];

  // Les images seront réclamées dans la seconde qui vient : on les met en cache
  // pendant que l'utilisateur lit la liste, plutôt qu'au moment de l'afficher.
  prewarmCovers(fusion.map(h => h.isbn13));
  return fusion;
}

/** @id domain.catalogue.stats @do compter_catalogue @role donnee @layer domain
 *  @human Combien le catalogue connaît de tomes, de séries, et combien de fiches
 *         complètes sont en cache — de quoi suivre l'amorçage. */
export async function catalogueStats(): Promise<{ tomes: number; series: number; fiches: number; couvertures: number }> {
  const r = await query<{ tomes: string; series: string }>(
    `SELECT count(*)::text AS tomes, count(DISTINCT series_title)::text AS series FROM catalog`);
  const f = await query<{ n: string }>('SELECT count(*)::text AS n FROM metadata_cache');
  const c = await query<{ n: string }>('SELECT count(*)::text AS n FROM cover_sources');
  return {
    tomes: Number(r.rows[0]?.tomes ?? 0),
    series: Number(r.rows[0]?.series ?? 0),
    fiches: Number(f.rows[0]?.n ?? 0),
    couvertures: Number(c.rows[0]?.n ?? 0),
  };
}
