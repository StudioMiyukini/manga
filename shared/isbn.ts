/*
 * @id      shared.isbn
 * @do      valider_et_normaliser_isbn
 * @role    rule
 * @layer   core
 * @human   Nettoie un ISBN saisi ou scanné, convertit les ISBN-10 en 13, et
 *          vérifie la clé de contrôle — la porte d'entrée de toute la collection.
 */

/** @id shared.isbn.normalize @do retirer_separateurs @role rule @layer core
 *  @human Enlève tirets et espaces pour ne garder que les chiffres (et un X final). */
export function normalizeIsbn(raw: string): string {
  return String(raw).replace(/[\s-]/g, '').toUpperCase();
}

/** @id shared.isbn.check13 @do calculer_cle_ean13 @role rule @layer core
 *  @human Clé de contrôle EAN-13 sur 12 chiffres : poids 1 et 3 alternés. */
function checkDigit13(twelve: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = twelve.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/** @id shared.isbn.from10 @do convertir_isbn10_en_13 @role rule @layer core
 *  @human Un ISBN-10 devient un ISBN-13 en préfixant 978 et en recalculant la clé. */
export function isbn10to13(raw: string): string {
  const s = normalizeIsbn(raw);
  if (!/^\d{9}[\dX]$/.test(s)) throw new Error('ISBN-10 invalide (10 caractères attendus)');
  const body = '978' + s.slice(0, 9);
  return body + String(checkDigit13(body));
}

/** @id shared.isbn.to10 @do convertir_isbn13_en_10 @role rule @layer core
 *  @human ISBN-13 → ISBN-10 (uniquement préfixe 978), pour les services indexés
 *         par ISBN-10 (images Amazon). Renvoie null pour un 979. */
export function isbn13to10(raw: string): string | null {
  const s = normalizeIsbn(raw);
  if (!/^978\d{10}$/.test(s)) return null;
  const core = s.slice(3, 12); // 9 chiffres
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (core.charCodeAt(i) - 48) * (10 - i);
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : String(c));
}

/** @id shared.isbn.valid13 @do verifier_isbn13 @role rule @layer core
 *  @human Vrai si la chaîne est 13 chiffres avec une clé de contrôle correcte. */
export function isValidIsbn13(raw: string): boolean {
  const s = normalizeIsbn(raw);
  if (!/^\d{13}$/.test(s)) return false;
  return checkDigit13(s.slice(0, 12)) === s.charCodeAt(12) - 48;
}

/** @id shared.isbn.toIsbn13 @do forcer_forme_isbn13 @role rule @layer core
 *  @human Accepte ISBN-10 ou 13 et renvoie un ISBN-13 valide, sinon lève. */
export function toIsbn13(raw: string): string {
  const s = normalizeIsbn(raw);
  if (/^\d{9}[\dX]$/.test(s) && s.length === 10) {
    const conv = isbn10to13(s);
    if (isValidIsbn13(conv)) return conv;
    throw new Error('ISBN-10 : clé de contrôle invalide');
  }
  if (isValidIsbn13(s)) return s;
  throw new Error('ISBN invalide');
}
