/*
 * @id      security.middleware
 * @do      durcir_requetes_http
 * @role    securite
 * @layer   infra
 * @human   Limiteur de débit global, en-têtes de sécurité et garde CSRF —
 *          repris du durcissement de apps/admin. Une app multi-comptes exposée
 *          sur Internet ne peut pas s'en passer.
 */
import type { Request, Response, NextFunction } from 'express';
import { safeEqual } from './auth.ts';

// ---- limiteur de débit (seau à jetons par IP) ----
const CAP = 240, REFILL = 8; // rafale 240, puis 8/s
const buckets = new Map<string, { tokens: number; at: number }>();

function clientIp(req: Request): string {
  return (req.headers['cf-connecting-ip'] as string) || req.ip || 'inconnu';
}

/** @id security.middleware.rateLimit @do limiter_debit @role securite @layer infra
 *  @human Rejette (429) au-delà du débit toléré ; une requête refusée ne coûte
 *         qu'une lecture d'en-tête. */
export function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const ip = clientIp(req);
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b) { b = { tokens: CAP, at: now }; buckets.set(ip, b); }
  b.tokens = Math.min(CAP, b.tokens + ((now - b.at) / 1000) * REFILL);
  b.at = now;
  if (b.tokens < 1) { res.setHeader('Retry-After', '2'); res.status(429).json({ error: 'trop de requêtes' }); return; }
  b.tokens -= 1;
  next();
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, b] of buckets) {
    if (Math.min(CAP, b.tokens + ((now - b.at) / 1000) * REFILL) >= CAP) buckets.delete(ip);
  }
}, 5 * 60 * 1000).unref();

// ---- plafond global de connexions ----
let loginTimes: number[] = [];
const LOGIN_WINDOW = 60_000, LOGIN_MAX = 30;
/** @id security.middleware.loginFlooded @do plafonner_connexions @role securite @layer infra
 *  @human Vrai si trop de tentatives de connexion sur la dernière minute, toutes
 *         IP confondues — insensible à la rotation d'adresse. */
export function loginFlooded(): boolean {
  const cut = Date.now() - LOGIN_WINDOW;
  loginTimes = loginTimes.filter(t => t > cut);
  return loginTimes.length >= LOGIN_MAX;
}
export function noteLogin(): void { loginTimes.push(Date.now()); }

/** @id security.middleware.headers @do poser_entetes_securite @role securite @layer infra
 *  @human En-têtes durcis + CSP. Plus aucun hôte tiers en img-src : les
 *         couvertures passent toutes par /covers/<isbn>.jpg, servi par nous.
 *         Une URL distante qui s'y glisserait serait bloquee, donc visible. */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; " +
    "img-src 'self' data:; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com; " +
    "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  next();
}

/** @id security.middleware.csrf @do verifier_csrf @role securite @layer infra
 *  @human Compare le jeton d'en-tête au jeton de session, en temps constant. */
export function checkCsrf(req: Request, res: Response, next: NextFunction): void {
  const tok = req.get('X-CSRF-Token');
  if (!tok || !req.session.csrf || !safeEqual(tok, req.session.csrf)) {
    res.status(403).json({ error: 'csrf invalide' }); return;
  }
  next();
}
