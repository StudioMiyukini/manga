/*
 * @id      domain.validation
 * @do      valider_entrees_utilisateur
 * @role    rule
 * @layer   domain
 * @human   Contrôles purs et testables sur les entrées : email, mot de passe,
 *          statut, nom d'emprunteur, numéro de tome. Rejette avant la base.
 */

/** @id domain.validation.email @do valider_email @role rule @layer domain
 *  @human Forme d'email simple et longueur bornée. */
export function isEmail(s: unknown): s is string {
  return typeof s === 'string' && s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
}

/** @id domain.validation.password @do valider_mot_de_passe @role rule @layer domain
 *  @human Au moins 8 caractères, borné pour éviter un scrypt sur charge géante. */
export function isPassword(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 8 && s.length <= 200;
}

/** @id domain.validation.status @do valider_statut @role rule @layer domain
 *  @human Un tome est « possédé » ou « souhaité », rien d'autre. */
export function isStatus(s: unknown): s is 'owned' | 'wanted' {
  return s === 'owned' || s === 'wanted';
}

/** @id domain.validation.borrower @do valider_emprunteur @role rule @layer domain
 *  @human Nom d'emprunteur non vide et borné. */
export function isBorrower(s: unknown): s is string {
  return typeof s === 'string' && s.trim().length >= 1 && s.length <= 120;
}

/** @id domain.validation.volume @do valider_numero_tome @role rule @layer domain
 *  @human Numéro de tome optionnel : entier positif raisonnable ou absent. */
export function cleanVolume(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null;
}

/** @id domain.validation.releaseDate @do valider_date_sortie @role rule @layer domain
 *  @human Date de sortie optionnelle au format ISO AAAA-MM-JJ, sinon null. */
export function cleanReleaseDate(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) ? null : v;
}

/** @id domain.validation.text @do borner_texte @role rule @layer domain
 *  @human Coupe un texte libre (titre, résumé) à une longueur maximale. */
export function boundedText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}
