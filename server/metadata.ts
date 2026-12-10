/*
 * @id      domain.metadata
 * @do      recuperer_metadonnees_isbn
 * @role    donnee
 * @layer   domain
 * @human   Proxy serveur : interroge Google Books puis Open Library par ISBN et
 *          renvoie une fiche normalisée (titre, série, tome, couverture, résumé).
 *          Appels côté serveur uniquement — aucune clé ni CORS côté navigateur.
 */
import { eq, sql } from 'drizzle-orm';
import { getDb, schema } from './db/client.ts';
import { isbn13to10 } from '../shared/isbn.ts';

export interface BookMeta {
  isbn13: string;
  title: string;
  seriesTitle: string;
  volumeNo: number | null;
  author: string;
  illustrator: string;
  publisher: string;
  date: string;         // date/année de parution (catalogue)
  pages: number | null;
  coverUrl: string;
  summary: string;
  source: 'google' | 'openlibrary' | 'bnf' | 'none';
}

// Un résultat de recherche par titre/auteur : de quoi choisir, trier, puis ajouter.
export interface SearchHit {
  isbn13: string;
  title: string;
  seriesTitle: string;
  volumeNo: number | null;
  author: string;
  date: string;
  coverUrl: string;
}

/** @id domain.metadata.volumeFromTitle @do deviner_numero_tome @role rule @layer domain
 *  @human Extrait un numéro de tome d'un titre (« …, Vol. 7 », « Tome 3 »). Pur. */
export function volumeFromTitle(title: string): number | null {
  const m = /(?:vol(?:ume)?\.?|tome|t\.?|#)\s*(\d{1,4})/i.exec(title || '');
  return m ? Number(m[1]) : null;
}

/** @id domain.metadata.seriesFromTitle @do deviner_serie @role rule @layer domain
 *  @human Retire la mention de tome pour approcher le nom de série. Pur. */
export function seriesFromTitle(title: string): string {
  return (title || '')
    .replace(/[,–-]?\s*(?:vol(?:ume)?\.?|tome|t\.?|#)\s*\d{1,4}.*$/i, '')
    .trim();
}

/** @id domain.metadata.parseGoogle @do normaliser_google_books @role donnee @layer domain
 *  @human Transforme une réponse Google Books en fiche normalisée. Pur/testable. */
export function parseGoogle(isbn13: string, json: unknown): BookMeta | null {
  const j = json as { items?: Array<{ volumeInfo?: Record<string, unknown> }> };
  const v = j?.items?.[0]?.volumeInfo;
  if (!v) return null;
  const title = String(v.title ?? '');
  const subtitle = v.subtitle ? ` ${v.subtitle as string}` : '';
  const full = (title + subtitle).trim();
  const links = v.imageLinks as { thumbnail?: string; smallThumbnail?: string } | undefined;
  const cover = (links?.thumbnail || links?.smallThumbnail || '').replace(/^http:/, 'https:');
  const authors = Array.isArray(v.authors) ? (v.authors as string[]).join(', ') : '';
  return {
    isbn13,
    title: full,
    seriesTitle: (v.series as string) || seriesFromTitle(full),
    volumeNo: volumeFromTitle(full),
    author: authors,
    illustrator: '',
    publisher: String(v.publisher ?? ''),
    date: String(v.publishedDate ?? ''),
    pages: typeof v.pageCount === 'number' ? v.pageCount : null,
    coverUrl: cover,
    summary: String(v.description ?? ''),
    source: 'google',
  };
}

/** @id domain.metadata.parseOpenLibrary @do normaliser_open_library @role donnee @layer domain
 *  @human Transforme une réponse Open Library (clé ISBN:xxx) en fiche. Pur/testable. */
export function parseOpenLibrary(isbn13: string, json: unknown): BookMeta | null {
  const j = json as Record<string, { title?: string; authors?: Array<{ name?: string }>; publishers?: Array<{ name?: string }>; publish_date?: string; number_of_pages?: number; cover?: { large?: string; medium?: string }; excerpts?: Array<{ text?: string }> }>;
  const rec = j?.[`ISBN:${isbn13}`];
  if (!rec) return null;
  const title = String(rec.title ?? '');
  return {
    isbn13,
    title,
    seriesTitle: seriesFromTitle(title),
    volumeNo: volumeFromTitle(title),
    author: (rec.authors || []).map(a => a.name).filter(Boolean).join(', '),
    illustrator: '',
    publisher: (rec.publishers || []).map(p => p.name).filter(Boolean).join(', '),
    date: String(rec.publish_date ?? ''),
    pages: typeof rec.number_of_pages === 'number' ? rec.number_of_pages : null,
    coverUrl: (rec.cover?.large || rec.cover?.medium || '').replace(/^http:/, 'https:'),
    summary: rec.excerpts?.[0]?.text ?? '',
    source: 'openlibrary',
  };
}

async function fetchJson(url: string): Promise<unknown | null> {
  const t = await fetchText(url);
  if (t === null) return null;
  try { return JSON.parse(t); } catch { return null; }
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 8000);
    const r = await fetch(url, { signal: ac.signal, headers: { 'user-agent': 'miyukini-manga/0.1' } });
    clearTimeout(to);
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
}

/** @id domain.metadata.parseBnf @do normaliser_bnf @role donnee @layer domain
 *  @human Transforme un enregistrement Dublin Core de la BnF (catalogue FR) en
 *         fiche. La série et le n° de tome viennent de « Collection : X ; N ». Pur. */
// Extrait les champs d'UN record BnF (Dublin Core). Gère les deux formats de
// manga rencontrés : tome via « Collection : Série ; N » (Glénat) OU tome dans
// le titre « Série. N / auteur… » (Delcourt).
function bnfRecordFields(xml: string) {
  const pick = (tag: string): string => {
    const m = new RegExp(`<dc:${tag}[^>]*>([^<]*)</dc:${tag}>`, 'i').exec(xml);
    return m ? m[1].trim() : '';
  };
  const rawTitle = pick('title');
  // Titre sans la mention de responsabilité (« … / auteur, X ; dessin, Y »).
  const cleanTitle = rawTitle.split(' / ')[0].trim();
  const descs = [...xml.matchAll(/<dc:description[^>]*>([^<]*)<\/dc:description>/gi)].map(m => m[1]);

  let series = '', vol: number | null = null;
  for (const d of descs) {
    const m = /Collection\s*:\s*(.+?)\s*;\s*(\d+)\s*$/.exec(d.trim());
    if (m) { series = m[1].trim(); vol = Number(m[2]); break; }
  }
  if (!series) {
    // « Série. 12 » ou « Série, tome 12 » en fin de titre nettoyé.
    const m = /^(.*?)[.,]\s*(?:tome\s*|t\.?\s*|vol(?:ume)?\.?\s*|#\s*)?(\d{1,4})\s*$/i.exec(cleanTitle);
    if (m) { series = m[1].trim(); vol = Number(m[2]); }
  }
  if (!series) { series = seriesFromTitle(cleanTitle); vol = volumeFromTitle(cleanTitle); }

  // Nettoie « Nom (dates). Rôle » -> « Nom » (BnF met la fonction en suffixe).
  const author = pick('creator')
    .replace(/\s*\(.*$/, '')
    .replace(/\.\s*(Auteur|Autre|Illustrateur|Dessinateur|Sc[eé]nariste|Traducteur|Adaptateur|[EÉ]diteur)\b.*$/i, '')
    .trim();
  // Dessinateur : le contributeur marqué « Illustrateur » ou « Dessinateur ».
  const illM = /<dc:contributor[^>]*>([^<]*?(?:Illustrateur|Dessinateur)[^<]*)<\/dc:contributor>/i.exec(xml);
  const illustrator = illM ? illM[1].replace(/\s*\(.*?\)/g, '').replace(/\.\s*(Illustrateur|Dessinateur).*$/i, '').trim() : '';
  const publisher = pick('publisher').replace(/\s*\(.*$/, '').trim();
  const date = pick('date');
  // Pagination depuis dc:format « 1 vol. (208 p.) : … ».
  const pagesM = /\((\d+)\s*p/.exec(pick('format'));
  const pages = pagesM ? Number(pagesM[1]) : null;
  const ark = /ark:\/12148\/(cb\w+)/.exec(xml);
  const isbn13 = (/(?:ISBN|EAN)\s+(97[89]\d{10})/.exec(xml) || [])[1] || '';
  return {
    isbn13,
    title: series && vol !== null ? `${series}, tome ${vol}` : cleanTitle,
    seriesTitle: series,
    volumeNo: vol,
    author,
    illustrator,
    publisher,
    date,
    pages,
    coverUrl: ark ? `https://catalogue.bnf.fr/couverture?appName=NE&idArk=ark:/12148/${ark[1]}&couverture=1` : '',
    // Pas de vrai synopsis à la BnF : on laisse vide pour que celui de Google
    // (récupéré en parallèle) alimente la fiche.
    summary: '',
  };
}

export function parseBnf(isbn13: string, xml: string): BookMeta | null {
  const nb = /<srw:numberOfRecords>(\d+)<\/srw:numberOfRecords>/.exec(xml);
  if (nb && nb[1] === '0') return null;
  const f = bnfRecordFields(xml);
  if (!f.title) return null;
  return { ...f, isbn13, source: 'bnf' };
}

/** @id domain.metadata.parseBnfList @do normaliser_recherche_bnf @role donnee @layer domain
 *  @human Découpe une réponse SRU BnF multi-records en liste de résultats FR
 *         (titre, série, tome, auteur, couverture via ark) ayant un ISBN. Pur. */
export function parseBnfList(xml: string): SearchHit[] {
  const out: SearchHit[] = [];
  const seen = new Set<string>();
  for (const chunk of xml.split('<srw:record>').slice(1)) {
    const rec = chunk.split('</srw:record>')[0];
    const f = bnfRecordFields(rec);
    if (!/^\d{13}$/.test(f.isbn13) || seen.has(f.isbn13)) continue;
    seen.add(f.isbn13);
    out.push({ isbn13: f.isbn13, title: f.title, seriesTitle: f.seriesTitle, volumeNo: f.volumeNo, author: f.author, date: f.date, coverUrl: f.coverUrl });
  }
  return out;
}

/** @id domain.metadata.parseGoogleList @do normaliser_recherche_google @role donnee @layer domain
 *  @human Transforme une réponse de recherche Google Books en liste de résultats
 *         (titre, auteur, série, tome, couverture) — seulement ceux qui ont un
 *         ISBN-13, pour pouvoir les ajouter ensuite. Pur/testable. */
export function parseGoogleList(json: unknown): SearchHit[] {
  const j = json as { items?: Array<{ volumeInfo?: Record<string, unknown> }> };
  const out: SearchHit[] = [];
  const seen = new Set<string>();
  for (const it of j?.items ?? []) {
    const v = it.volumeInfo;
    if (!v) continue;
    const ids = (v.industryIdentifiers as Array<{ type?: string; identifier?: string }>) || [];
    const isbn13 = ids.find(x => x.type === 'ISBN_13')?.identifier || '';
    if (!/^\d{13}$/.test(isbn13) || seen.has(isbn13)) continue;
    seen.add(isbn13);
    const title = (String(v.title ?? '') + (v.subtitle ? ` ${v.subtitle as string}` : '')).trim();
    const links = v.imageLinks as { thumbnail?: string; smallThumbnail?: string } | undefined;
    out.push({
      isbn13,
      title,
      seriesTitle: (v.series as string) || seriesFromTitle(title),
      volumeNo: volumeFromTitle(title),
      author: Array.isArray(v.authors) ? (v.authors as string[]).join(', ') : '',
      date: String(v.publishedDate ?? ''),
      coverUrl: (links?.thumbnail || links?.smallThumbnail || '').replace(/^http:/, 'https:'),
    });
  }
  return out;
}

// ISBN de l'aire francophone : préfixe 978-2 ou 979-10.
function isFrenchIsbn(isbn13: string): boolean {
  return isbn13.startsWith('9782') || isbn13.startsWith('97910');
}

/** @id domain.metadata.lookup @do chercher_metadonnees @role donnee @layer domain
 *  @human Cache d'abord, puis Google Books, puis Open Library. Rend toujours une
 *         fiche (source 'none' si rien trouvé) pour que l'ajout reste possible. */
export async function lookupIsbn(isbn13: string, opts: { force?: boolean } = {}): Promise<BookMeta> {
  if (!opts.force) {
    const cached = await getDb().select({ payload: schema.metadataCache.payload })
      .from(schema.metadataCache).where(eq(schema.metadataCache.isbn13, isbn13)).limit(1);
    if (cached[0]) return cached[0].payload as BookMeta;
  }

  const key = process.env.MANGA_GOOGLE_BOOKS_KEY;
  const tryGoogle = async (): Promise<BookMeta | null> => {
    // Sans clé, l'API partage un quota quotidien minuscule (429 fréquent) : la
    // clé optionnelle la rend fiable et apporte résumés (et couvertures quand
    // elles existent). Google renvoie fréquemment 503 : on réessaie — plus
    // longtemps pour le synopsis, seule source (la BnF n'en a pas).
    const url = `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}&country=FR${key ? `&key=${key}` : ''}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      const g = await fetchJson(url);
      if (g && !(g as { error?: unknown }).error) return parseGoogle(isbn13, g);
      await new Promise(r => setTimeout(r, 500));
    }
    return null;
  };
  const tryBnf = async (): Promise<BookMeta | null> => {
    const xml = await fetchText(`https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=bib.isbn%20all%20%22${isbn13}%22&recordSchema=dublincore&maximumRecords=1`);
    return xml ? parseBnf(isbn13, xml) : null;
  };
  const tryOpenLibrary = async (): Promise<BookMeta | null> => {
    const o = await fetchJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`);
    return o ? parseOpenLibrary(isbn13, o) : null;
  };

  // Deux sources se complètent : la BnF connaît la série et le n° de tome des
  // éditions FR mais n'a pas d'image ; Google Books a les couvertures et les
  // résumés. On les interroge en parallèle et on FUSIONNE plutôt que de laisser
  // la première gagner — sinon, pour un ISBN FR, la couverture Google serait
  // ignorée.
  const french = isFrenchIsbn(isbn13);
  const [g, b] = await Promise.all([tryGoogle(), french ? tryBnf() : Promise.resolve(null)]);

  // Titre / série / tome : la BnF prime pour le FR, Google sinon.
  let primary: BookMeta | null = french ? (b?.title ? b : g) : (g?.title ? g : b);
  if (!primary || !primary.title) {
    const o = await tryOpenLibrary();
    if (o?.title) primary = o;
  }
  if (!primary) primary = { isbn13, title: '', seriesTitle: '', volumeNo: null, author: '', illustrator: '', publisher: '', date: '', pages: null, coverUrl: '', summary: '', source: 'none' };

  // Couverture, par ordre de qualité/fiabilité pour les éditions FR :
  //   1. vignette BnF (portée par le record BnF) — la meilleure pour le manga FR
  //   2. image Google (rare en FR mais nette quand présente)
  //   3. image Amazon par ISBN-10 (bonne couverture des éditions FR)
  //   4. repli Open Library par ISBN
  // Le client masque l'image si une source renvoie 404.
  const isbn10 = isbn13to10(isbn13);
  const coverUrl = primary.coverUrl || g?.coverUrl
    || (isbn10 ? `https://images-na.ssl-images-amazon.com/images/P/${isbn10}.01._SCLZZZZZZZ_.jpg` : '')
    || (primary.title ? `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false` : '');
  // Synopsis : celui de Google d'abord (la BnF n'en a pas), sinon celui de la
  // source primaire.
  const summary = g?.summary || primary.summary || '';
  const author = primary.author || g?.author || '';
  const illustrator = primary.illustrator || g?.illustrator || '';
  const publisher = primary.publisher || g?.publisher || '';
  const date = primary.date || g?.date || '';
  const pages = primary.pages ?? g?.pages ?? null;
  const meta: BookMeta = { ...primary, coverUrl, summary, author, illustrator, publisher, date, pages };

  // On met en cache un résultat trouvé — SAUF une fiche FR sans synopsis : le
  // synopsis ne vient que de Google, souvent en 503 ; ne pas figer une fiche
  // incomplète permet de le récupérer à la prochaine consultation.
  if (meta.source !== 'none' && !(french && meta.summary === '')) {
    await getDb().insert(schema.metadataCache).values({ isbn13, payload: meta })
      .onConflictDoUpdate({ target: schema.metadataCache.isbn13, set: { payload: meta, fetchedAt: sql`now()` } });
  }
  return meta;
}

/** @id domain.metadata.search @do rechercher_catalogue @role donnee @layer domain
 *  @human Recherche par titre/auteur via Google Books (texte libre) et renvoie
 *         les résultats ayant un ISBN-13, pour choisir puis ajouter. Retry 503. */
// Couverture Amazon par ISBN-10 — UNIQUEMENT en dernier recours (source non
// officielle) quand aucune image légitime n'est disponible.
function amazonCover(isbn13: string): string {
  const i10 = isbn13to10(isbn13);
  return i10 ? `https://images-na.ssl-images-amazon.com/images/P/${i10}.01._SCLZZZZZZZ_.jpg` : '';
}

export async function searchCatalog(q: string, lang: 'fr' | 'all' = 'fr'): Promise<SearchHit[]> {
  const hits = lang === 'fr' ? await searchBnf(q) : await searchGoogle(q);
  // Amazon seulement si la source légitime n'a pas d'image.
  return hits.map(h => h.coverUrl ? h : { ...h, coverUrl: amazonCover(h.isbn13) });
}

/** @id domain.metadata.searchBnf @do rechercher_bnf @role donnee @layer domain
 *  @human Recherche FR sur le catalogue BnF (titre/auteur), couvertures via ark.
 *         Source légitime, éditions françaises uniquement. */
async function searchBnf(q: string): Promise<SearchHit[]> {
  const query = encodeURIComponent(`bib.anywhere all "${q.replace(/"/g, '')}"`);
  const xml = await fetchText(`https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&query=${query}&recordSchema=dublincore&maximumRecords=25`);
  if (!xml) return [];
  // Éditions FR : ISBN de l'aire francophone (978-2 / 979-10).
  return parseBnfList(xml).filter(h => h.isbn13.startsWith('9782') || h.isbn13.startsWith('97910'));
}

async function searchGoogle(q: string): Promise<SearchHit[]> {
  const key = process.env.MANGA_GOOGLE_BOOKS_KEY;
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&country=FR&maxResults=20&printType=books${key ? `&key=${key}` : ''}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const j = await fetchJson(url);
    if (j && !(j as { error?: unknown }).error) return parseGoogleList(j);
    await new Promise(r => setTimeout(r, 400));
  }
  return [];
}
