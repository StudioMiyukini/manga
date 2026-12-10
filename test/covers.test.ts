// TDD — cache des couvertures : validation d'ISBN, URL locale, et surtout la
// liste des sources autorisees, qui borne ce que le serveur accepte d'aller
// telecharger. Pur, sans base ni reseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIsbn13, localCoverUrl, isSourceAllowed, coverFile } from '../server/covers.ts';

test('isIsbn13 : 13 chiffres et rien d\'autre', () => {
  assert.equal(isIsbn13('9782413002727'), true);
  assert.equal(isIsbn13('978241300272'), false);   // 12
  assert.equal(isIsbn13('97824130027270'), false); // 14
  assert.equal(isIsbn13('978-2413002727'), false);
  assert.equal(isIsbn13('978241300272X'), false);
  assert.equal(isIsbn13(''), false);
});

test('localCoverUrl : URL locale, ou vide si l\'ISBN n\'en est pas un', () => {
  assert.equal(localCoverUrl('9782413002727'), '/covers/9782413002727.jpg');
  assert.equal(localCoverUrl('pas-un-isbn'), '');
});

test('coverFile : le nom de fichier ne peut pas remonter hors du dossier', () => {
  // L'ISBN est valide par construction ; on verifie qu'aucun separateur ne
  // survit dans le nom, ce qui interdit ../ meme si un appelant se trompait.
  const f = coverFile('9782413002727');
  assert.ok(f.endsWith('9782413002727.jpg'));
  assert.ok(!f.includes('..'));
});

test('isSourceAllowed : seuls les hotes des sources de metadonnees, en HTTPS', () => {
  assert.equal(isSourceAllowed('https://catalogue.bnf.fr/couverture?idArk=ark:/12148/cb45'), true);
  assert.equal(isSourceAllowed('https://covers.openlibrary.org/b/isbn/9782413002727-L.jpg'), true);
  assert.equal(isSourceAllowed('https://books.google.com/books/content?id=x'), true);
  assert.equal(isSourceAllowed('https://lh3.googleusercontent.com/img'), true);
  assert.equal(isSourceAllowed('https://m.media-amazon.com/images/P/2413002723.jpg'), true);
});

test('isSourceAllowed : tout le reste est refuse', () => {
  // Sans HTTPS : une couverture ne justifie pas un aller-retour en clair.
  assert.equal(isSourceAllowed('http://catalogue.bnf.fr/couverture'), false);
  // Hote inconnu, y compris un sous-domaine qui ressemble.
  assert.equal(isSourceAllowed('https://exemple.test/couverture.jpg'), false);
  assert.equal(isSourceAllowed('https://catalogue.bnf.fr.exemple.test/x.jpg'), false);
  // Schemas qui feraient lire un fichier local ou joindre le reseau interne.
  assert.equal(isSourceAllowed('file:///C:/Windows/win.ini'), false);
  assert.equal(isSourceAllowed('https://127.0.0.1:3014/api/health'), false);
  assert.equal(isSourceAllowed(''), false);
  assert.equal(isSourceAllowed('pas une url'), false);
});

test('normaliserImage : ramene une grande image a la taille d\'affichage', async () => {
  const sharp = (await import('sharp')).default;
  const { normaliserImage } = await import('../server/covers.ts');
  // Une couverture « pleine resolution » comme en sert la BnF.
  const source = await sharp({ create: { width: 1600, height: 2400, channels: 3, background: { r: 180, g: 30, b: 60 } } })
    .jpeg({ quality: 95 }).toBuffer();

  const reduite = await normaliserImage(source);
  const m = await sharp(reduite).metadata();

  assert.ok(reduite.length < source.length, 'doit peser moins que la source');
  assert.ok((m.width ?? 0) <= 500, `largeur ${m.width} doit tenir dans 500 px`);
  assert.ok((m.height ?? 0) <= 750, `hauteur ${m.height} doit tenir dans 750 px`);
  assert.equal(m.format, 'jpeg');
});

test('normaliserImage : une image deja petite n\'est pas agrandie', async () => {
  const sharp = (await import('sharp')).default;
  const { normaliserImage } = await import('../server/covers.ts');
  const petite = await sharp({ create: { width: 200, height: 300, channels: 3, background: { r: 10, g: 10, b: 10 } } })
    .jpeg({ quality: 80 }).toBuffer();
  const m = await sharp(await normaliserImage(petite)).metadata();
  assert.equal(m.width, 200);
  assert.equal(m.height, 300);
});

test('normaliserImage : ce qui n\'est pas une image ressort intact', async () => {
  const { normaliserImage } = await import('../server/covers.ts');
  // Plutot que de perdre le fichier : une couverture lourde vaut mieux que rien.
  const nImporteQuoi = Buffer.from('ceci n\'est pas une image');
  assert.deepEqual(await normaliserImage(nImporteQuoi), nImporteQuoi);
});
