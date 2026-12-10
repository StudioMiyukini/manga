// TDD — normalisation des métadonnées (E3, pur : parseurs sans réseau ni DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGoogle, parseOpenLibrary, volumeFromTitle, seriesFromTitle } from '../server/metadata.ts';

test('volumeFromTitle : reconnaît les formes courantes', () => {
  assert.equal(volumeFromTitle('Vinland Saga, Vol. 7'), 7);
  assert.equal(volumeFromTitle('Berserk Tome 12'), 12);
  assert.equal(volumeFromTitle('One Piece #103'), 103);
  assert.equal(volumeFromTitle('Un titre sans numéro'), null);
});

test('seriesFromTitle : retire la mention de tome', () => {
  assert.equal(seriesFromTitle('Vinland Saga, Vol. 7'), 'Vinland Saga');
  assert.equal(seriesFromTitle('Berserk Tome 12'), 'Berserk');
});

test('parseGoogle : extrait titre, couverture (https), tome', () => {
  const meta = parseGoogle('9781612624204', {
    items: [{ volumeInfo: {
      title: 'Vinland Saga', subtitle: 'Vol. 7',
      description: 'Un résumé.',
      imageLinks: { thumbnail: 'http://books.google.com/x.jpg' },
    } }],
  });
  assert.ok(meta);
  assert.equal(meta!.title, 'Vinland Saga Vol. 7');
  assert.equal(meta!.volumeNo, 7);
  assert.equal(meta!.coverUrl.startsWith('https://'), true, 'couverture forcée en https');
  assert.equal(meta!.source, 'google');
});

test('parseGoogle : réponse vide -> null', () => {
  assert.equal(parseGoogle('x', {}), null);
  assert.equal(parseGoogle('x', { items: [] }), null);
});

test('parseOpenLibrary : lit la clé ISBN:xxx', () => {
  const meta = parseOpenLibrary('9780306406157', {
    'ISBN:9780306406157': { title: 'Berserk Tome 3', cover: { large: 'http://covers.openlibrary.org/b.jpg' } },
  });
  assert.ok(meta);
  assert.equal(meta!.title, 'Berserk Tome 3');
  assert.equal(meta!.volumeNo, 3);
  assert.equal(meta!.seriesTitle, 'Berserk');
  assert.equal(meta!.coverUrl.startsWith('https://'), true);
});
