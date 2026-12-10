/*
 * @id      ui.api.auth
 * @do      exposer_routes_authentification
 * @role    orchestration
 * @layer   ui
 * @human   Inscription, connexion, déconnexion, et « qui suis-je ». La session
 *          porte l'id user ; tout le reste de l'API s'y réfère.
 */
import { Router, type Request } from 'express';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db/client.ts';
import { hashPassword, verifyPassword } from '../auth.ts';
import { isEmail, isPassword } from '../validation.ts';
import { loginFlooded, noteLogin, checkCsrf } from '../security.ts';

export const authRouter = Router();

function issueSession(req: Request, userId: number): void {
  req.session.userId = userId;
  req.session.csrf = crypto.randomBytes(24).toString('hex');
}

/** @id ui.api.auth.register @do inscrire_utilisateur @role orchestration @layer ui
 *  @human Crée un compte si l'email est libre, puis ouvre la session. */
authRouter.post('/register', async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!isEmail(email) || !isPassword(password)) { res.status(400).json({ error: 'email ou mot de passe invalide (8 caractères min)' }); return; }
  const exists = await getDb().select({ id: schema.users.id }).from(schema.users)
    .where(eq(schema.users.email, email.toLowerCase())).limit(1);
  if (exists.length) { res.status(409).json({ error: 'compte déjà existant' }); return; }
  const { salt, hash } = await hashPassword(password);
  const r = await getDb().insert(schema.users)
    .values({ email: email.toLowerCase(), passHash: hash, salt })
    .returning({ id: schema.users.id });
  req.session.regenerate(err => {
    if (err) { res.status(500).json({ error: 'session' }); return; }
    issueSession(req, r[0].id);
    res.status(201).json({ email: email.toLowerCase(), csrf: req.session.csrf });
  });
});

/** @id ui.api.auth.login @do connecter_utilisateur @role orchestration @layer ui
 *  @human Vérifie le mot de passe (temps constant) et ouvre la session. Le hash
 *         est toujours calculé, même email inconnu, pour ne pas trahir par le temps. */
authRouter.post('/login', async (req, res) => {
  if (loginFlooded()) { res.status(429).json({ error: 'trop de tentatives, réessaie dans une minute' }); return; }
  noteLogin();
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') { res.status(400).json({ error: 'requête invalide' }); return; }
  const r = await getDb()
    .select({ id: schema.users.id, passHash: schema.users.passHash, salt: schema.users.salt })
    .from(schema.users).where(eq(schema.users.email, email.toLowerCase())).limit(1);
  const row = r[0];
  // Sel/hash factices si l'email est inconnu : on effectue quand même un scrypt.
  const salt = row?.salt ?? '00000000000000000000000000000000';
  const hash = row?.passHash ?? '00';
  const ok = await verifyPassword(password, salt, hash);
  if (!ok || !row) { res.status(401).json({ error: 'identifiants invalides' }); return; }
  req.session.regenerate(err => {
    if (err) { res.status(500).json({ error: 'session' }); return; }
    issueSession(req, row.id);
    res.json({ email: email.toLowerCase(), csrf: req.session.csrf });
  });
});

/** @id ui.api.auth.logout @do deconnecter @role orchestration @layer ui
 *  @human Détruit la session. Protégé CSRF comme toute mutation. */
authRouter.post('/logout', checkCsrf, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

/** @id ui.api.auth.me @do lire_session @role orchestration @layer ui
 *  @human Renvoie l'utilisateur courant et un jeton CSRF frais, ou 401. */
authRouter.get('/me', async (req, res) => {
  if (!req.session.userId) { res.status(401).json({ error: 'non authentifié' }); return; }
  const r = await getDb().select({ email: schema.users.email }).from(schema.users)
    .where(eq(schema.users.id, req.session.userId)).limit(1);
  if (!r[0]) { req.session.destroy(() => {}); res.status(401).json({ error: 'non authentifié' }); return; }
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.json({ email: r[0].email, csrf: req.session.csrf });
});
