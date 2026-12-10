// TDD — parseur de recherche Google Books (liste), pur/sans réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGoogleList } from '../server/metadata.ts';

const JSON_RESP = {
  items: [
    { volumeInfo: {
      title: 'Vinland Saga', subtitle: 'Tome 7', authors: ['Makoto Yukimura'],
      industryIdentifiers: [{ type: 'ISBN_10', identifier: '2820XXXX' }, { type: 'ISBN_13', identifier: '9782820330000' }],
      imageLinks: { thumbnail: 'http://x/y.jpg' },
    } },
    { volumeInfo: { title: 'Sans ISBN', authors: ['Anon'] } }, // ignoré (pas d'ISBN-13)
    { volumeInfo: {
      title: 'Vinland Saga', subtitle: 'Tome 7',
      industryIdentifiers: [{ type: 'ISBN_13', identifier: '9782820330000' }], // doublon
    } },
  ],
};

test('parseGoogleList : ne garde que les entrées avec ISBN-13, sans doublon', () => {
  const hits = parseGoogleList(JSON_RESP);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].isbn13, '9782820330000');
  assert.equal(hits[0].author, 'Makoto Yukimura');
  assert.equal(hits[0].volumeNo, 7);
  assert.equal(hits[0].seriesTitle, 'Vinland Saga');
  assert.equal(hits[0].coverUrl.startsWith('https://'), true);
});

test('parseGoogleList : réponse vide', () => {
  assert.deepEqual(parseGoogleList({}), []);
});
