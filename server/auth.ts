/*
 * @id      security.auth
 * @do      gerer_mots_de_passe_et_sessions
 * @role    securite
 * @layer   domain
 * @human   Hachage scrypt asynchrone (jamais synchrone : bloquerait la boucle),
 *          comparaison en temps constant, et garde d'authentification. Repris du
 *          durcissement de apps/admin.
 */
import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

function scrypt(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, Buffer.from(saltHex, 'hex'), SCRYPT.keylen, SCRYPT,
      (err, buf) => err ? reject(err) : resolve(buf));
  });
}

/** @id security.auth.hash @do hacher_mot_de_passe @role securite @layer domain
 *  @human Produit {salt, hash} pour un nouveau mot de passe. Sel aléatoire. */
export async function hashPassword(password: string): Promise<{ salt: string; hash: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt)).toString('hex');
  return { salt, hash };
}

/** @id security.auth.verify @do verifier_mot_de_passe @role securite @layer domain
 *  @human Vrai si le mot de passe correspond au couple {salt, hash} stocké.
 *         Comparaison en temps constant. */
export async function verifyPassword(password: string, saltHex: string, hashHex: string): Promise<boolean> {
  try {
    const derived = await scrypt(password, saltHex);
    const stored = Buffer.from(hashHex, 'hex');
    return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
  } catch { return false; }
}

/** @id security.auth.safeEqual @do comparer_temps_constant @role securite @layer domain
 *  @human Compare deux chaînes sans fuir leur longueur (jetons CSRF, etc.). */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

declare module 'express-session' {
  interface SessionData { userId?: number; csrf?: string; }
}

/** @id security.auth.require @do exiger_session @role securite @layer domain
 *  @human Bloque toute route non authentifiée : 401 JSON pour l'API. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (req.session && req.session.userId) { next(); return; }
  res.status(401).json({ error: 'non authentifié' });
}

/** @id security.auth.userId @do lire_user_de_session @role securite @layer domain
 *  @human L'id de l'utilisateur courant — jamais lu d'ailleurs que de la session. */
export function currentUserId(req: Request): number {
  return req.session.userId as number;
}
