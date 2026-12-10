/*
 * @id      ui.api.loans
 * @do      exposer_vue_prets
 * @role    orchestration
 * @layer   ui
 * @human   La vue des prêts du user : ce qui est dehors, et l'historique. Toujours
 *          restreint aux tomes du user via jointure sur items.user_id.
 */
import { Router } from 'express';
import { query } from '../db.ts';
import { requireAuth, currentUserId } from '../auth.ts';
import { localCoverUrl } from '../covers.ts';

export const loansRouter = Router();
loansRouter.use(requireAuth);

/** @id ui.api.loans.list @do lister_prets @role orchestration @layer ui
 *  @human Prêts actifs d'abord (les plus anciens en tête), puis l'historique rendu. */
loansRouter.get('/', async (req, res) => {
  const uid = currentUserId(req);
  const r = await query(`
    SELECT l.id, l.borrower_name, l.lent_at, l.returned_at,
           i.id AS item_id, i.isbn13, i.title, i.series_title, i.volume_no, i.cover_url
    FROM loans l
    JOIN items i ON i.id = l.item_id
    WHERE i.user_id = $1
    ORDER BY (l.returned_at IS NULL) DESC, l.lent_at DESC
    LIMIT 500`, [uid]);
  // Comme la collection : jamais d'hote tiers dans la reponse.
  res.json({ loans: r.rows.map(l => ({ ...l, cover_url: localCoverUrl(l.isbn13) || l.cover_url })) });
});
