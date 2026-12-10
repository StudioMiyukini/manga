/*
 * @id      ui.api.stats
 * @do      exposer_statistiques
 * @role    orchestration
 * @layer   ui
 * @human   Statistiques de la collection du user (à la MangaCollec) : nombre de
 *          tomes et de séries, répartition par éditeur, lecture, prêts. Pure
 *          agrégation SQL, toujours filtrée par le user de session.
 */
import { Router } from 'express';
import { query } from '../db.ts';
import { requireAuth, currentUserId } from '../auth.ts';

export const statsRouter = Router();
statsRouter.use(requireAuth);

/** @id ui.api.stats.get @do calculer_statistiques @role orchestration @layer ui
 *  @human Compte tomes/séries, possédés/souhaités, lus/à lire, prêtés, et le
 *         top des éditeurs. */
statsRouter.get('/', async (req, res) => {
  const uid = currentUserId(req);
  const totals = (await query<{ owned: string; wanted: string; read: string; series: string }>(`
    SELECT
      count(*) FILTER (WHERE status='owned')                       AS owned,
      count(*) FILTER (WHERE status='wanted')                      AS wanted,
      count(*) FILTER (WHERE status='owned' AND is_read)           AS read,
      count(DISTINCT series_title) FILTER (WHERE status='owned' AND series_title <> '') AS series
    FROM items WHERE user_id=$1`, [uid])).rows[0];

  const loaned = (await query<{ n: string }>(
    `SELECT count(*) AS n FROM loans l JOIN items i ON i.id=l.item_id
     WHERE i.user_id=$1 AND l.returned_at IS NULL`, [uid])).rows[0].n;

  const byPublisher = (await query<{ publisher: string; n: string }>(`
    SELECT COALESCE(NULLIF(publisher,''),'—') AS publisher, count(*) AS n
    FROM items WHERE user_id=$1 AND status='owned'
    GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 8`, [uid])).rows;

  const bySeries = (await query<{ series_title: string; n: string }>(`
    SELECT series_title, count(*) AS n
    FROM items WHERE user_id=$1 AND status='owned' AND series_title <> ''
    GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 8`, [uid])).rows;

  res.json({
    owned: Number(totals.owned), wanted: Number(totals.wanted),
    read: Number(totals.read), series: Number(totals.series), loaned: Number(loaned),
    byPublisher: byPublisher.map(r => ({ publisher: r.publisher, count: Number(r.n) })),
    topSeries: bySeries.map(r => ({ series: r.series_title, count: Number(r.n) })),
  });
});
