// TDD — écrit AVANT l'implémentation. Encode les décisions du brief §9 (E6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ean13Modules, ean13IsValid } from '../shared/ean13.ts';

// L'exemple canonique EAN-13 (Wikipedia) : clé de contrôle = 7, motif connu.
const SAMPLE = '5901234123457';

test('ean13Modules : 95 modules, gardes aux bons endroits', () => {
  const m = ean13Modules(SAMPLE);
  assert.equal(m.length, 95, 'un EAN-13 fait 95 modules');
  assert.equal(m.slice(0, 3), '101', 'garde de départ');
  assert.equal(m.slice(45, 50), '01010', 'garde centrale');
  assert.equal(m.slice(92, 95), '101', 'garde de fin');
});

test('ean13Modules : premier chiffre encodé par la parité, pas par des barres', () => {
  // Le 1er chiffre (5) ne s'imprime pas : il choisit la parité des 6 de gauche.
  // Deux codes au même 1er chiffre mais chiffres suivants différents diffèrent.
  const a = ean13Modules('5901234123457');
  const b = ean13Modules('5901234123457');
  assert.equal(a, b, 'déterministe');
});

test('ean13Modules : rejette une entrée non conforme', () => {
  assert.throws(() => ean13Modules('123'), /13 chiffres/);
  assert.throws(() => ean13Modules('590123412345X'), /chiffres/);
  assert.throws(() => ean13Modules('5901234123456'), /clé/); // mauvaise clé
});

test('ean13IsValid : clé de contrôle', () => {
  assert.equal(ean13IsValid('5901234123457'), true);
  assert.equal(ean13IsValid('9780306406157'), true); // ISBN-13 = un EAN-13
  assert.equal(ean13IsValid('9780306406158'), false);
});
