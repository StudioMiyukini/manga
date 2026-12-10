/*
 * @id      ui.api.items
 * @do      exposer_routes_collection
 * @role    orchestration
 * @layer   ui
 * @human   La collection : ajouter par ISBN (avec métadonnées), lister, changer
 *          le statut, éditer, supprimer. CHAQUE requête est filtrée par le user
 *          de session — c'est la défense contre l'accès aux tomes d'autrui (IDOR).
 */
import { Router } from 'express';
import { and, eq, ne, isNull } from 'drizzle-orm';
import { query } from '../db.ts';
import { getDb, schema } from '../db/client.ts';
import { requireAuth, currentUserId } from '../auth.ts';
import { checkCsrf } from '../security.ts';
import { toIsbn13 } from '../../shared/isbn.ts';
import { lookupIsbn } from '../metadata.ts';
import { searchAndFeed } from '../catalogue.ts';
import { cacheCover, localCoverUrl, localiserCouvertures } from '../covers.ts';
import { isStatus, isBorrower, cleanVolume, cleanReleaseDate, boundedText } from '../validation.ts';

export const itemsRouter = Router();
itemsRouter.use(requireAuth);

/** @id ui.api.items.search @do rechercher_par_titre_auteur @role orchestration @layer ui
 *  @human Recherche catalogue par titre ou auteur (texte libre) : renvoie des
 *         résultats à choisir, sans rien enregistrer. */
itemsRouter.get('/search', async (req, res) => {
  const q = (req.query.q || '').toString().trim();
  if (q.length < 2 || q.length > 120) { res.status(400).json({ error: 'requête trop courte' }); return; }
  const lang = req.query.lang === 'all' ? 'all' : 'fr';
  res.json({ results: await localiserCouvertures(await searchAndFeed(q, lang)) });
});

/** @id ui.api.items.suggestions @do suggerer_tomes_suivants @role orchestration @layer ui
 *  @human Pour un tome donné, propose les tomes SUIVANTS de la même série (via
 *         le catalogue), en marquant ceux déjà présents dans la collection du
 *         user — de quoi voir d'un coup ce qu'il reste à acheter. */
itemsRouter.get('/:id/suggestions', async (req, res) => {
  const uid = currentUserId(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'id invalide' }); return; }
  const it = await getDb()
    .select({ series_title: schema.items.seriesTitle, volume_no: schema.items.volumeNo })
    .from(schema.items)
    .where(and(eq(schema.items.id, id), eq(schema.items.userId, uid))).limit(1);
  const cur = it[0];
  if (!cur) { res.status(404).json({ error: 'tome introuvable' }); return; }
  if (!cur.series_title) { res.json({ suggestions: [] }); return; }

  const hits = await searchAndFeed(cur.series_title, 'fr');
  const owned = new Set((await getDb().select({ isbn13: schema.items.isbn13 }).from(schema.items)
    .where(eq(schema.items.userId, uid))).map(r => r.isbn13));
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(cur.series_title);

  const seenVol = new Set<number>();
  const out: Array<{ isbn13: string; coverUrl: string; owned: boolean } & Record<string, unknown>> = [];
  for (const h of hits
    .filter(h => norm(h.seriesTitle) === target)
    .filter(h => h.volumeNo != null && (cur.volume_no == null || h.volumeNo > cur.volume_no))
    .sort((a, b) => (a.volumeNo ?? 0) - (b.volumeNo ?? 0))) {
    if (seenVol.has(h.volumeNo!)) continue;
    seenVol.add(h.volumeNo!);
    out.push({ ...h, owned: owned.has(h.isbn13) });
    if (out.length >= 8) break;
  }
  res.json({ suggestions: await localiserCouvertures(out) });
});

/** @id ui.api.items.backfill @do completer_fiches_existantes @role orchestration @layer ui
 *  @human Re-récupère les métadonnées de tous les tomes du user et complète les
 *         fiches anciennes (synopsis, dessinateur, éditeur, pages) sans écraser
 *         une valeur déjà remplie par du vide. Uniformise aussi le nom de série. */
itemsRouter.post('/backfill', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const rows = (await query<{ id: number; isbn13: string; series_title: string; volume_no: number | null;
    title: string; author: string; illustrator: string; publisher: string; pages: number | null;
    summary: string; cover_url: string }>(
    `SELECT id, isbn13, series_title, volume_no, title, author, illustrator, publisher, pages, summary, cover_url
     FROM items WHERE user_id=$1`, [uid])).rows;
  let updated = 0;
  for (const it of rows) {
    let m;
    try { m = await lookupIsbn(it.isbn13, { force: true }); } catch { continue; }
    if (m.source === 'none') continue;
    // Met la couverture en cache local (ou garde ce qu'on a déjà).
    const localCover = await cacheCover(it.isbn13, m.coverUrl || '');
    const cover = localCover || (it.cover_url && !it.cover_url.startsWith('/covers/') ? it.cover_url : m.coverUrl);
    await query(`UPDATE items SET
        series_title=$3, volume_no=$4, title=$5, author=$6, illustrator=$7,
        publisher=$8, pages=$9, summary=$10, cover_url=$11
      WHERE id=$1 AND user_id=$2`,
      [it.id, uid,
        m.seriesTitle || it.series_title,
        m.volumeNo ?? it.volume_no,
        m.title || it.title,
        m.author || it.author,
        m.illustrator || it.illustrator,
        m.publisher || it.publisher,
        m.pages ?? it.pages,
        m.summary || it.summary,
        cover]);
    updated++;
  }
  res.json({ updated, total: rows.length });
});

/** @id ui.api.items.agenda @do agenda_sorties @role orchestration @layer ui
 *  @human Agenda des sorties par collection : pour chaque série suivie (possédée),
 *         les tomes du catalogue que le user n'a pas encore ET qui portent une
 *         date, triés du plus récent au plus ancien. Ne devine pas les parutions
 *         futures non annoncées (aucune source fiable) : montre le réel daté. */
itemsRouter.get('/agenda', async (req, res) => {
  const uid = currentUserId(req);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const seriesRows = await getDb().selectDistinct({ series_title: schema.items.seriesTitle })
    .from(schema.items)
    .where(and(eq(schema.items.userId, uid), eq(schema.items.status, 'owned'), ne(schema.items.seriesTitle, '')))
    .limit(25);
  const owned = new Set((await getDb().select({ isbn13: schema.items.isbn13 }).from(schema.items)
    .where(eq(schema.items.userId, uid))).map(r => r.isbn13));

  const perSeries = await Promise.all(seriesRows.map(async ({ series_title }) => {
    const hits = await searchAndFeed(series_title, 'fr');
    const t = norm(series_title);
    return hits
      .filter(h => norm(h.seriesTitle) === t && h.volumeNo != null && h.date && !owned.has(h.isbn13))
      .map(h => ({ series: series_title, volumeNo: h.volumeNo, isbn13: h.isbn13, coverUrl: h.coverUrl, date: h.date }));
  }));

  const seen = new Set<string>();
  const releases = perSeries.flat()
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter(r => (seen.has(r.isbn13) ? false : (seen.add(r.isbn13), true)))
    .slice(0, 120);
  res.json({ releases: await localiserCouvertures(releases) });
});

/** @id ui.api.items.seriesStatus @do etat_completion_serie @role orchestration @layer ui
 *  @human Pour une série, croise le catalogue (BnF) et la collection du user :
 *         renvoie le nombre possédé, le total connu, et la LISTE DES TOMES
 *         MANQUANTS (à acheter) — la fonction phare de MangaCollec. */
itemsRouter.get('/series-status', async (req, res) => {
  const uid = currentUserId(req);
  const series = (req.query.series || '').toString().trim();
  if (!series) { res.status(400).json({ error: 'série manquante' }); return; }
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(series);

  // Match normalisé : « Tanya the Evil » et « Tanya, the evil » comptent comme
  // la même série (virgule/casse ignorées).
  const mine = await getDb()
    .select({ volume_no: schema.items.volumeNo, series_title: schema.items.seriesTitle })
    .from(schema.items).where(eq(schema.items.userId, uid));
  const ownedVols = new Set(mine.filter(r => norm(r.series_title) === target)
    .map(r => r.volume_no).filter((v): v is number => v != null));

  const hits = await searchAndFeed(series, 'fr');
  const byVol = new Map<number, { volumeNo: number; isbn13: string; coverUrl: string; title: string; date: string }>();
  for (const h of hits) {
    if (norm(h.seriesTitle) !== target || h.volumeNo == null) continue;
    if (!byVol.has(h.volumeNo)) byVol.set(h.volumeNo, { volumeNo: h.volumeNo, isbn13: h.isbn13, coverUrl: h.coverUrl, title: h.title, date: h.date });
  }
  const catVols = [...byVol.keys()];
  const total = catVols.length ? Math.max(...catVols) : ownedVols.size;
  const missing = [...byVol.values()]
    .filter(v => !ownedVols.has(v.volumeNo))
    .sort((a, b) => a.volumeNo - b.volumeNo);
  res.json({ series, ownedCount: ownedVols.size, total, missing: await localiserCouvertures(missing) });
});

/** @id ui.api.items.list @do lister_collection @role orchestration @layer ui
 *  @human Tous les tomes du user courant, série puis tome, avec l'emprunt actif. */
itemsRouter.get('/', async (req, res) => {
  const uid = currentUserId(req);
  const r = await query(`
    SELECT i.*, l.borrower_name, l.lent_at
    FROM items i
    LEFT JOIN loans l ON l.item_id = i.id AND l.returned_at IS NULL
    WHERE i.user_id = $1
    ORDER BY i.series_title, i.volume_no NULLS LAST, i.title`, [uid]);
  // Une fiche ancienne peut encore porter une URL distante : on ne renvoie que
  // du local, la migration 006 ayant deja mis la provenance de cote.
  res.json({ items: r.rows.map(i => ({ ...i, cover_url: localCoverUrl(i.isbn13) || i.cover_url })) });
});

/** @id ui.api.items.lookup @do previsualiser_isbn @role orchestration @layer ui
 *  @human Renvoie les métadonnées d'un ISBN sans rien enregistrer (aperçu au scan). */
itemsRouter.get('/lookup/:isbn', async (req, res) => {
  let isbn13: string;
  try { isbn13 = toIsbn13(req.params.isbn); } catch { res.status(400).json({ error: 'ISBN invalide' }); return; }
  const meta = await lookupIsbn(isbn13);
  res.json({ meta: (await localiserCouvertures([meta]))[0] });
});

/** @id ui.api.items.add @do ajouter_tome @role orchestration @layer ui
 *  @human Ajoute un tome à la collection du user. Complète par les métadonnées,
 *         mais laisse l'utilisateur écraser chaque champ. Idempotent par ISBN. */
itemsRouter.post('/', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const b = req.body ?? {};
  let isbn13: string;
  try { isbn13 = toIsbn13(String(b.isbn ?? '')); } catch { res.status(400).json({ error: 'ISBN invalide' }); return; }
  if (b.status !== undefined && !isStatus(b.status)) { res.status(400).json({ error: 'statut invalide' }); return; }

  const meta = await lookupIsbn(isbn13);
  // La date de parution du catalogue (année BnF ou date Google) sert de date de
  // sortie par défaut si l'utilisateur n'en fournit pas.
  const catalogDate = cleanReleaseDate(meta.date) || (/^\d{4}$/.test(meta.date) ? `${meta.date}-01-01` : null);
  const row = {
    series_title: boundedText(b.seriesTitle ?? meta.seriesTitle, 300),
    volume_no: b.volumeNo !== undefined ? cleanVolume(b.volumeNo) : meta.volumeNo,
    title: boundedText(b.title ?? meta.title, 500),
    author: boundedText(b.author ?? meta.author, 300),
    illustrator: boundedText(b.illustrator ?? meta.illustrator, 300),
    publisher: boundedText(b.publisher ?? meta.publisher, 300),
    pages: b.pages !== undefined ? cleanVolume(b.pages) : meta.pages,
    // Couverture mise en cache localement ; on garde l'URL distante en repli.
    cover_url: (await cacheCover(isbn13, boundedText(b.coverUrl ?? meta.coverUrl, 1000))) || boundedText(b.coverUrl ?? meta.coverUrl, 1000),
    summary: boundedText(b.summary ?? meta.summary, 5000),
    status: isStatus(b.status) ? b.status : 'owned',
    release_date: cleanReleaseDate(b.releaseDate) ?? catalogDate,
  };
  try {
    const r = await query(`
      INSERT INTO items(user_id,isbn13,series_title,volume_no,title,author,illustrator,publisher,pages,cover_url,summary,status,release_date)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT (user_id, isbn13) DO UPDATE SET
        series_title=EXCLUDED.series_title, volume_no=EXCLUDED.volume_no, title=EXCLUDED.title,
        author=EXCLUDED.author, illustrator=EXCLUDED.illustrator, publisher=EXCLUDED.publisher, pages=EXCLUDED.pages,
        cover_url=EXCLUDED.cover_url, summary=EXCLUDED.summary,
        status=EXCLUDED.status, release_date=EXCLUDED.release_date
      RETURNING *`,
      [uid, isbn13, row.series_title, row.volume_no, row.title, row.author, row.illustrator, row.publisher, row.pages, row.cover_url, row.summary, row.status, row.release_date]);
    res.status(201).json({ item: r.rows[0], meta });
  } catch { res.status(500).json({ error: 'enregistrement impossible' }); }
});

/** @id ui.api.items.update @do modifier_tome @role orchestration @layer ui
 *  @human Modifie un tome — mais uniquement s'il appartient au user (WHERE user_id). */
itemsRouter.patch('/:id', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'id invalide' }); return; }
  const b = req.body ?? {};
  if (b.status !== undefined && !isStatus(b.status)) { res.status(400).json({ error: 'statut invalide' }); return; }
  // COALESCE partout : un champ non fourni reste inchangé (sans quoi une simple
  // bascule de statut effacerait le n° de tome et la date).
  const r = await query(`
    UPDATE items SET
      status = COALESCE($3, status),
      series_title = COALESCE($4, series_title),
      volume_no = COALESCE($5, volume_no),
      release_date = COALESCE($6, release_date),
      is_read = COALESCE($7, is_read)
    WHERE id = $1 AND user_id = $2
    RETURNING *`,
    [id, uid,
      isStatus(b.status) ? b.status : null,
      b.seriesTitle !== undefined ? boundedText(b.seriesTitle, 300) : null,
      b.volumeNo !== undefined ? cleanVolume(b.volumeNo) : null,
      b.releaseDate !== undefined ? cleanReleaseDate(b.releaseDate) : null,
      typeof b.isRead === 'boolean' ? b.isRead : null]);
  if (!r.rows[0]) { res.status(404).json({ error: 'tome introuvable' }); return; }
  res.json({ item: r.rows[0] });
});

/** @id ui.api.items.remove @do supprimer_tome @role orchestration @layer ui
 *  @human Supprime un tome du user (et ses prêts, par cascade). Scoping user_id. */
itemsRouter.delete('/:id', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'id invalide' }); return; }
  const r = await getDb().delete(schema.items)
    .where(and(eq(schema.items.id, id), eq(schema.items.userId, uid)))
    .returning({ id: schema.items.id });
  if (!r.length) { res.status(404).json({ error: 'tome introuvable' }); return; }
  res.json({ ok: true });
});

/** @id ui.api.items.lend @do preter_tome @role orchestration @layer ui
 *  @human Ouvre un prêt sur un tome du user, si aucun prêt actif ne court déjà. */
itemsRouter.post('/:id/lend', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const id = Number(req.params.id);
  const borrower = (req.body ?? {}).borrower;
  if (!Number.isInteger(id) || !isBorrower(borrower)) { res.status(400).json({ error: 'id ou emprunteur invalide' }); return; }
  const owned = await getDb().select({ id: schema.items.id }).from(schema.items)
    .where(and(eq(schema.items.id, id), eq(schema.items.userId, uid))).limit(1);
  if (!owned.length) { res.status(404).json({ error: 'tome introuvable' }); return; }
  const active = await getDb().select({ id: schema.loans.id }).from(schema.loans)
    .where(and(eq(schema.loans.itemId, id), isNull(schema.loans.returnedAt))).limit(1);
  if (active.length) { res.status(409).json({ error: 'déjà prêté' }); return; }
  const r = await query('INSERT INTO loans(item_id,borrower_name) VALUES($1,$2) RETURNING *', [id, borrower.trim()]);
  res.status(201).json({ loan: r.rows[0] });
});

/** @id ui.api.items.return @do rendre_tome @role orchestration @layer ui
 *  @human Clôt le prêt actif d'un tome du user. Vérifie l'appartenance via jointure. */
itemsRouter.post('/:id/return', checkCsrf, async (req, res) => {
  const uid = currentUserId(req);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: 'id invalide' }); return; }
  const r = await query(`
    UPDATE loans SET returned_at = now()
    WHERE item_id = $1 AND returned_at IS NULL
      AND item_id IN (SELECT id FROM items WHERE user_id = $2)
    RETURNING *`, [id, uid]);
  if (!r.rows[0]) { res.status(404).json({ error: 'aucun prêt actif' }); return; }
  res.json({ loan: r.rows[0] });
});
