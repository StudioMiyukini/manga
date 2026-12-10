// TDD — validateurs d'entrée (E2/E3, purs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEmail, isPassword, isStatus, isBorrower, cleanVolume, cleanReleaseDate, boundedText } from '../server/validation.ts';

test('isEmail', () => {
  assert.equal(isEmail('a@b.co'), true);
  assert.equal(isEmail('pasunemail'), false);
  assert.equal(isEmail('a@b'), false);
  assert.equal(isEmail(42), false);
});

test('isPassword : 8 à 200 caractères', () => {
  assert.equal(isPassword('1234567'), false);
  assert.equal(isPassword('12345678'), true);
  assert.equal(isPassword('x'.repeat(201)), false);
});

test('isStatus', () => {
  assert.equal(isStatus('owned'), true);
  assert.equal(isStatus('wanted'), true);
  assert.equal(isStatus('borrowed'), false);
});

test('isBorrower', () => {
  assert.equal(isBorrower('Léa'), true);
  assert.equal(isBorrower('   '), false);
  assert.equal(isBorrower(''), false);
});

test('cleanVolume', () => {
  assert.equal(cleanVolume('7'), 7);
  assert.equal(cleanVolume(12), 12);
  assert.equal(cleanVolume(''), null);
  assert.equal(cleanVolume('abc'), null);
  assert.equal(cleanVolume(-1), null);
});

test('cleanReleaseDate', () => {
  assert.equal(cleanReleaseDate('2026-08-23'), '2026-08-23');
  assert.equal(cleanReleaseDate('23/08/2026'), null);
  assert.equal(cleanReleaseDate('2026-13-01'), null);
});

test('boundedText', () => {
  assert.equal(boundedText('abc', 2), 'ab');
  assert.equal(boundedText(123, 5), '');
});
