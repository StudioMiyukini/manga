/*
 * @id      shared.ean13
 * @do      encoder_code_barres_ean13
 * @role    rule
 * @layer   core
 * @human   Transforme un ISBN-13 en motif de barres EAN-13 (95 modules) que le
 *          client dessine plein écran pour le libraire.
 */

// Codes des chiffres. L = parité impaire, G = paire, R = complément de L.
const L = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const G = ['0100111','0110011','0011011','0100001','0011101','0111001','0000101','0010001','0001001','0010111'];
const R = ['1110010','1100110','1101100','1000010','1011100','1001110','1010000','1000100','1001000','1110100'];
// Le 1er chiffre choisit la parité (L ou G) des six chiffres de gauche.
const PARITY = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];

/** @id shared.ean13.checkDigit @do calculer_cle @role rule @layer core
 *  @human Clé de contrôle des 12 premiers chiffres (poids 1 et 3 alternés). */
export function ean13CheckDigit(twelve: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const d = twelve.charCodeAt(i) - 48;
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/** @id shared.ean13.valid @do verifier_ean13 @role rule @layer core
 *  @human Vrai si 13 chiffres avec clé de contrôle correcte. */
export function ean13IsValid(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return ean13CheckDigit(code.slice(0, 12)) === code.charCodeAt(12) - 48;
}

/** @id shared.ean13.modules @do produire_motif_barres @role rule @layer core
 *  @human Renvoie 95 modules 0/1 (1 = barre) : garde, 6 gauche, garde centrale,
 *         6 droite, garde. Le 1er chiffre ne s'imprime pas, il fixe la parité. */
export function ean13Modules(code: string): string {
  if (!/^\d{13}$/.test(code)) throw new Error('EAN-13 : 13 chiffres attendus');
  if (!ean13IsValid(code)) throw new Error('EAN-13 : clé de contrôle invalide');

  const first = code.charCodeAt(0) - 48;
  const parity = PARITY[first];
  let out = '101'; // garde de départ
  for (let i = 1; i <= 6; i++) {
    const d = code.charCodeAt(i) - 48;
    out += parity[i - 1] === 'L' ? L[d] : G[d];
  }
  out += '01010'; // garde centrale
  for (let i = 7; i <= 12; i++) {
    out += R[code.charCodeAt(i) - 48];
  }
  out += '101'; // garde de fin
  return out;
}
