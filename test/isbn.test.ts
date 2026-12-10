// TDD — écrit AVANT l'implémentation. Validation/normalisation ISBN (E3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIsbn, isbn10to13, isbn13to10, isValidIsbn13 } from '../shared/isbn.ts';

test('isbn13to10 : conversion inverse (préfixe 978)', () => {
  assert.equal(isbn13to10('9782723489898'), '2723489892');
  assert.equal(isbn13to10('9780306406157'), '0306406152');
  assert.equal(isbn13to10('9791091234567'), null); // 979 : pas d'ISBN-10
});

test('normalizeIsbn : retire tirets et espaces', () => {
  assert.equal(normalizeIsbn('978-3-16-148410-0'), '9783161484100');
  assert.equal(normalizeIsbn('  978 0306 406157 '), '9780306406157');
});

test('isbn10to13 : conversion connue', () => {
  // 0-306-40615-2 -> 978-0-306-40615-7
  assert.equal(isbn10to13('0306406152'), '9780306406157');
});

test('isbn10to13 : gère le X final (chiffre de contrôle 10)', () => {
  // 0-8044-2957-X -> 978-0-8044-2957-1
  assert.equal(isbn10to13('080442957X'), '9780804429573');
});

test('isValidIsbn13 : clé correcte / incorrecte', () => {
  assert.equal(isValidIsbn13('9783161484100'), true);
  assert.equal(isValidIsbn13('9780306406157'), true);
  assert.equal(isValidIsbn13('9783161484101'), false);
  assert.equal(isValidIsbn13('978316148410'), false); // trop court
  assert.equal(isValidIsbn13('97831614841aa'), false); // non numérique
});
