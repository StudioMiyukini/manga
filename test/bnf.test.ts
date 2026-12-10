// TDD — parseur BnF (source FR sans clé). Écrit avant l'implémentation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBnf, parseBnfList } from '../server/metadata.ts';

// Extrait réel de la réponse BnF (Dublin Core) pour One Piece tome 2 (Glénat).
const XML = `<?xml version="1.0"?><srw:searchRetrieveResponse xmlns:srw="x">
<srw:numberOfRecords>1</srw:numberOfRecords>
<oai_dc:dc xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier>http://catalogue.bnf.fr/ark:/12148/cb43487888c</dc:identifier>
<dc:title>Aux prises avec Baggy et ses hommes (Nouvelle édition) Eiichiro Oda</dc:title>
<dc:creator>Oda, Eiichirō (1975-....). Auteur du texte</dc:creator>
<dc:publisher>Glénat (Grenoble)</dc:publisher>
<dc:date>2013</dc:date>
<dc:description>Collection : One Piece ; 2</dc:description>
<dc:description>Collection : Shonen manga</dc:description>
<dc:identifier>ISBN 9782723489898</dc:identifier>
</oai_dc:dc></srw:searchRetrieveResponse>`;

test('parseBnf : série et numéro de tome depuis « Collection : X ; N »', () => {
  const m = parseBnf('9782723489898', XML);
  assert.ok(m);
  assert.equal(m!.seriesTitle, 'One Piece');
  assert.equal(m!.volumeNo, 2);
  assert.equal(m!.source, 'bnf');
  assert.ok(m!.title.length > 0);
  assert.match(m!.coverUrl, /catalogue\.bnf\.fr\/couverture.*cb43487888c/);
});

test('parseBnf : aucun enregistrement -> null', () => {
  assert.equal(parseBnf('x', '<srw:numberOfRecords>0</srw:numberOfRecords>'), null);
});

// Recherche BnF multi-records, format Delcourt (tome dans le titre « Série. N »).
const SRU = `<srw:searchRetrieveResponse xmlns:srw="x">
<srw:numberOfRecords>2</srw:numberOfRecords>
<srw:record><oai_dc:dc xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier>http://catalogue.bnf.fr/ark:/12148/cb46650058p</dc:identifier>
<dc:title>Tanya, the evil. 12 / auteur, Carlo Zen ; dessin, Chika Tôjô</dc:title>
<dc:creator>Zen, Carlo (1973-....). Auteur du texte</dc:creator>
<dc:description>Collection : Young</dc:description>
<dc:identifier>ISBN 9782413030249</dc:identifier>
</oai_dc:dc></srw:record>
<srw:record><oai_dc:dc xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier>http://catalogue.bnf.fr/ark:/12148/cb454653364</dc:identifier>
<dc:title>Tanya, the evil. 2 / auteur, Carlo Zen ; dessin, Chika Tojo</dc:title>
<dc:creator>Zen, Carlo (1973-....). Auteur du texte</dc:creator>
<dc:identifier>ISBN 9782413002727</dc:identifier>
</oai_dc:dc></srw:record>
</srw:searchRetrieveResponse>`;

test('parseBnfList : découpe les records, tome depuis le titre « Série. N »', () => {
  const hits = parseBnfList(SRU);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].isbn13, '9782413030249');
  assert.equal(hits[0].seriesTitle, 'Tanya, the evil');
  assert.equal(hits[0].volumeNo, 12);
  assert.equal(hits[0].author, 'Zen, Carlo');
  assert.match(hits[0].coverUrl, /catalogue\.bnf\.fr\/couverture.*cb46650058p/);
  assert.equal(hits[1].volumeNo, 2);
});
