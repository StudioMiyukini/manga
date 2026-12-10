// TDD — hachage de mot de passe et comparaison temps constant (E2, pur, sans DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword, safeEqual } from '../server/auth.ts';

test('hashPassword + verifyPassword : aller-retour', async () => {
  const { salt, hash } = await hashPassword('un-mot-de-passe-correct');
  assert.equal(await verifyPassword('un-mot-de-passe-correct', salt, hash), true);
  assert.equal(await verifyPassword('mauvais', salt, hash), false);
});

test('hashPassword : sel différent à chaque appel', async () => {
  const a = await hashPassword('x-secret-8');
  const b = await hashPassword('x-secret-8');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
});

test('verifyPassword : hash corrompu -> false, pas d\'exception', async () => {
  assert.equal(await verifyPassword('quoi', 'zz', 'zz'), false);
});

test('safeEqual', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('court', 'beaucoup-plus-long'), false);
});
