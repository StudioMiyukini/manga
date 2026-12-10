/*
 * @id      infra.http
 * @do      capturer_erreurs_async
 * @role    orchestration
 * @layer   infra
 * @human   Enveloppe les handlers async d'un routeur pour que tout rejet (panne
 *          DB, etc.) parte vers le middleware d'erreur au lieu de devenir un
 *          unhandledRejection — qui, sous Node, ferait tomber le process.
 */
import type { Router, Request, Response, NextFunction, RequestHandler, ErrorRequestHandler } from 'express';

/** @id infra.http.wrapAsyncRouter @do envelopper_routeur @role orchestration @layer infra
 *  @human Remplace chaque handler de route par une version qui rattrape les
 *         promesses rejetées. Les middlewares d'erreur (4 args) sont laissés tels quels. */
export function wrapAsyncRouter(router: Router): Router {
  const stack = (router as unknown as { stack: Array<{ route?: { stack: Array<{ handle: RequestHandler }> } }> }).stack;
  for (const layer of stack) {
    if (!layer.route) continue;
    for (const s of layer.route.stack) {
      const orig = s.handle;
      if (orig.length >= 4) continue; // gestionnaire d'erreur, on n'y touche pas
      s.handle = function (req: Request, res: Response, next: NextFunction) {
        Promise.resolve(orig(req, res, next)).catch(next);
      };
    }
  }
  return router;
}

/** @id infra.http.errorHandler @do repondre_erreur @role orchestration @layer infra
 *  @human Dernier filet : journalise et renvoie une erreur générique, jamais le
 *         détail interne au client. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error('[manga] erreur non capturée :', err instanceof Error ? err.message : err);
  if (res.headersSent) return;
  res.status(500).json({ error: 'erreur serveur' });
};
