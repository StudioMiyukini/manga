/*
 * @id      infra.server
 * @do      demarrer_serveur_manga
 * @role    orchestration
 * @layer   infra
 * @human   Point d'entrée : un seul process sert le client construit ET l'API sur
 *          le port 3014, derrière le tunnel manga.miyukini.org. Session, sécurité,
 *          routes, puis repli SPA.
 */
import express from 'express';
import session from 'express-session';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from './migrate.ts';
import { rateLimit, securityHeaders } from './security.ts';
import { ensureCover } from './covers.ts';
import { wrapAsyncRouter, errorHandler } from './http.ts';
import { authRouter } from './routes/auth.ts';
import { itemsRouter } from './routes/items.ts';
import { loansRouter } from './routes/loans.ts';
import { statsRouter } from './routes/stats.ts';

const PORT = Number(process.env.MANGA_PORT || 3014);
const HOST = process.env.MANGA_HOST || '127.0.0.1';
const SECRET = process.env.MANGA_SESSION_SECRET;
if (!SECRET) { console.error('[manga] MANGA_SESSION_SECRET manquant — voir .env.example'); process.exit(1); }

const here = dirname(fileURLToPath(import.meta.url));
// En dev le serveur tourne depuis server/ ; en prod le bundle est dans
// server/dist/. Le client construit est toujours dans ../dist relativement à la
// racine de l'app, soit ../dist ou ../../dist selon le cas.
const CLIENT_DIR = [resolve(here, '..', 'dist'), resolve(here, '..', '..', 'dist')]
  .find(d => existsSync(join(d, 'index.html'))) || resolve(here, '..', 'dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(rateLimit);
app.use(securityHeaders);
app.use(express.json({ limit: '32kb' }));
app.use(session({
  name: 'manga.sid',
  secret: SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'strict', secure: 'auto', maxAge: 30 * 24 * 60 * 60 * 1000 },
}));

/** @id infra.server.health @do exposer_sante @role orchestration @layer infra
 *  @human Sonde publique minimale pour le tunnel et la supervision. */
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'manga', at: Date.now() }));

/** @id infra.server.covers @do servir_couvertures @role orchestration @layer infra
 *  @human Sert les couvertures depuis le disque, et les y met si elles n'y sont
 *         pas encore : c'est la demande du navigateur qui remplit le cache. Le
 *         premier affichage paie le téléchargement, les suivants sont locaux.
 *         Cache long (l'ISBN identifie l'image de façon stable). Public : une
 *         couverture de livre n'est pas une donnée sensible. */
app.get('/covers/:name', async (req, res) => {
  const m = /^([0-9]{13})\.jpg$/.exec(req.params.name);
  if (!m) { res.status(404).end(); return; }
  let f: string | null = null;
  try { f = await ensureCover(m[1]); } catch { f = null; }
  if (!f || !existsSync(f)) {
    // Pas d'image trouvable : on le dit brièvement plutôt que de laisser le
    // navigateur retenir un échec pour un an.
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  createReadStream(f).pipe(res);
});

app.use('/auth', wrapAsyncRouter(authRouter));
app.use('/api/items', wrapAsyncRouter(itemsRouter));
app.use('/api/loans', wrapAsyncRouter(loansRouter));
app.use('/api/stats', wrapAsyncRouter(statsRouter));

// Toute route /api ou /auth non déclarée : refus JSON, jamais du HTML.
app.use(['/api', '/auth'], (_req, res) => res.status(404).json({ error: 'route inconnue' }));

// Filet d'erreurs pour les rejets async remontés par wrapAsyncRouter.
app.use(errorHandler);

// ---- service du client construit + repli SPA ----
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
/** @id infra.server.static @do servir_client @role orchestration @layer infra
 *  @human Sert dist/ en lecture seule, repli index.html pour les routes SPA.
 *         normalize+resolve interdit toute remontée hors de dist/. */
app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.status(405).end(); return; }
  const url = new URL(req.url, 'http://localhost');
  const wanted = resolve(CLIENT_DIR, '.' + normalize(url.pathname));
  const inRoot = wanted === CLIENT_DIR || wanted.startsWith(CLIENT_DIR + sep);
  const file = inRoot && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(CLIENT_DIR, 'index.html');
  if (!existsSync(file)) { res.status(503).type('text/plain').send('client non construit — npm run build'); return; }
  res.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
  res.setHeader('Cache-Control', file.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  createReadStream(file).pipe(res);
});

/** @id infra.server.boot @do amorcer @role orchestration @layer infra
 *  @human Applique les migrations puis écoute. Un schéma en retard planterait
 *         la première requête ; mieux vaut échouer au démarrage. */
migrate()
  .then(applied => {
    if (applied.length) console.log(`[manga] migrations : ${applied.join(', ')}`);
    app.listen(PORT, HOST, () => console.log(`[manga] écoute sur http://${HOST}:${PORT} (client: ${CLIENT_DIR})`));
  })
  .catch(e => { console.error('[manga] échec au démarrage :', e.message); process.exit(1); });
