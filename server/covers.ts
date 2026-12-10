/*
 * @id      infra.covers
 * @do      cacher_couvertures_localement
 * @role    donnee
 * @layer   infra
 * @human   Les couvertures ne sont jamais servies depuis un hôte tiers : l'app
 *          publie /covers/<isbn13>.jpg, et c'est le serveur qui va chercher
 *          l'image chez la source la première fois qu'un navigateur la demande.
 *          On garde la provenance en base (cover_sources) pour pouvoir aller la
 *          chercher plus tard, et le fichier sur disque une fois pour toutes.
 *          Découple l'app des hôtes tiers (fiabilité, vitesse, vie privée) et
 *          garde les images même si l'URL d'origine casse.
 */
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, sql } from 'drizzle-orm';
import { query } from './db.ts';
import { getDb, schema } from './db/client.ts';
import { isbn13to10 } from '../shared/isbn.ts';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
// Racine de l'app (server/ en dev, server/dist bundlé) : on remonte jusqu'au
// dossier qui contient package.json.
const ROOT = [resolve(here, '..'), resolve(here, '..', '..')].find(p => existsSync(join(p, 'package.json'))) || resolve(here, '..');
const DIR = process.env.MANGA_COVERS_DIR || join(ROOT, 'data', 'covers');
mkdirSync(DIR, { recursive: true });

// Hôtes dont on accepte de télécharger une image. La liste vient des sources de
// métadonnées (BnF, Google Books, Open Library, Amazon en dernier recours). Elle
// borne aussi ce que le serveur peut aller chercher : une URL arrivée en base
// par accident ne peut pas le faire sortir de ces domaines.
const HOTES = new Set([
  'catalogue.bnf.fr',
  'books.google.com',
  'books.googleusercontent.com',
  'covers.openlibrary.org',
  'images-na.ssl-images-amazon.com',
  'm.media-amazon.com',
]);

// Un octet de moins et ce n'est pas une couverture : les sources renvoient des
// GIF 1x1 ou des vignettes « pas d'image » plutôt qu'un 404 honnête.
const TAILLE_MINIMALE = 1500;
const TAILLE_MAXIMALE = 8 * 1024 * 1024;

// Les couvertures sont AFFICHÉES dans une grille de 3 à 4 colonnes : environ
// 120 px de large sur téléphone, 200 px sur écran. 500 px couvre donc les
// écrans à haute densité avec de la marge, et rien au-delà ne se voit.
//
// Ce que ça change, mesuré sur les six plus grosses images du cache : 767 ko en
// moyenne à l'arrivée, 90 ko après. La BnF sert des scans en pleine résolution
// — jusqu'à 1166 ko pour une vignette — et 97 fichiers sur 358 pesaient 86 % du
// cache. Sur un lien montant irrégulier, ça se voit à chaque ouverture.
const LARGEUR_MAX = 500;
const HAUTEUR_MAX = 750;
const QUALITE = 78;

/** @id infra.covers.isIsbn13 @do valider_isbn13 @role donnee @layer infra
 *  @human Un ISBN-13 et rien d'autre : c'est la seule clé acceptée, aussi bien
 *         comme nom de fichier que dans l'URL publique. */
export function isIsbn13(s: string): boolean {
  return typeof s === 'string' && /^[0-9]{13}$/.test(s);
}

/** @id infra.covers.file @do chemin_couverture @role donnee @layer infra
 *  @human Chemin disque de la couverture d'un ISBN. */
export function coverFile(isbn13: string): string { return join(DIR, `${isbn13}.jpg`); }

/** @id infra.covers.url @do url_locale_couverture @role donnee @layer infra
 *  @human URL publique de la couverture d'un ISBN, '' si l'ISBN n'en est pas un.
 *         C'est la seule forme d'URL que l'API doit renvoyer au client. */
export function localCoverUrl(isbn13: string): string {
  return isIsbn13(isbn13) ? `/covers/${isbn13}.jpg` : '';
}

/** @id infra.covers.has @do couverture_presente @role donnee @layer infra
 *  @human Vrai si la couverture est déjà sur le disque. */
export function hasCover(isbn13: string): boolean {
  return isIsbn13(isbn13) && existsSync(coverFile(isbn13));
}

/** @id infra.covers.allowed @do source_autorisee @role donnee @layer infra
 *  @human Vrai si l'URL est une image joignable en HTTPS sur un hôte connu.
 *         Tout le reste est refusé sans être téléchargé. */
export function isSourceAllowed(url: string): boolean {
  if (typeof url !== 'string' || !url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return HOTES.has(u.hostname) || u.hostname.endsWith('.googleusercontent.com');
  } catch { return false; }
}

/** @id infra.covers.remember @do memoriser_source @role donnee @layer infra
 *  @human Retient d'où vient la couverture d'un ISBN, pour aller la chercher
 *         quand un navigateur la demandera. Une source déjà connue n'est
 *         remplacée que par une autre source valide — jamais effacée par du vide. */
export async function rememberSource(isbn13: string, url: string): Promise<boolean> {
  if (!isIsbn13(isbn13) || !isSourceAllowed(url)) return false;
  await getDb().insert(schema.coverSources).values({ isbn13, url })
    .onConflictDoUpdate({ target: schema.coverSources.isbn13, set: { url, updatedAt: sql`now()` } });
  return true;
}

/** @id infra.covers.rememberMany @do memoriser_sources @role donnee @layer infra
 *  @human Même chose pour une liste (résultats de recherche, agenda des sorties) :
 *         un seul aller-retour en base au lieu d'un par ligne. */
export async function rememberSources(pairs: ReadonlyArray<{ isbn13: string; url: string }>): Promise<void> {
  const ok = pairs.filter(p => isIsbn13(p.isbn13) && isSourceAllowed(p.url));
  if (!ok.length) return;
  // Dédoublonné : un ISBN deux fois dans la même requête ferait échouer l'upsert
  // (« ON CONFLICT DO UPDATE ne peut pas toucher deux fois la même ligne »).
  const parIsbn = new Map(ok.map(p => [p.isbn13, p.url]));
  await query(
    `INSERT INTO cover_sources(isbn13, url)
     SELECT * FROM unnest($1::text[], $2::text[])
     ON CONFLICT (isbn13) DO UPDATE SET url = EXCLUDED.url, updated_at = now()`,
    [[...parIsbn.keys()], [...parIsbn.values()]]);
}

/** @id infra.covers.localiser @do localiser_couvertures @role donnee @layer infra
 *  @human Prépare une liste avant de la renvoyer au client : retient la
 *         provenance de chaque couverture, puis remplace l'URL distante par
 *         l'URL locale. Le client ne voit plus jamais d'hôte tiers, et le cache
 *         se remplira quand le navigateur affichera les images. */
export async function localiserCouvertures<T extends { isbn13: string; coverUrl: string }>(rows: T[]): Promise<T[]> {
  await rememberSources(rows.map(r => ({ isbn13: r.isbn13, url: r.coverUrl })));
  // Le navigateur va réclamer ces images dans la seconde : autant les avoir déjà
  // quand il le fera.
  prewarmCovers(rows.map(r => r.isbn13));
  return rows.map(r => {
    const locale = localCoverUrl(r.isbn13);
    return locale ? { ...r, coverUrl: locale } : r;
  });
}

/** @id infra.covers.candidates @do lister_sources_possibles @role donnee @layer infra
 *  @human Les endroits où chercher la couverture d'un ISBN, du plus légitime au
 *         moins : la source du catalogue, puis Open Library, puis Amazon. Une
 *         seule source ne suffit pas — la BnF répond 500 sur certaines notices,
 *         et Open Library ne connaît pas tout : c'est exactement ce qui laissait
 *         des cases vides. On essaie la suivante plutôt que d'abandonner. */
async function candidates(isbn13: string): Promise<string[]> {
  const r = await getDb().select({ url: schema.coverSources.url }).from(schema.coverSources)
    .where(eq(schema.coverSources.isbn13, isbn13)).limit(1);
  const i10 = isbn13to10(isbn13);
  const liste = [
    r[0]?.url ?? '',
    `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false`,
    i10 ? `https://images-na.ssl-images-amazon.com/images/P/${i10}.01._SCLZZZZZZZ_.jpg` : '',
  ];
  return [...new Set(liste.filter(isSourceAllowed))];
}

/** @id infra.covers.normaliser @do normaliser_image @role donnee @layer infra
 *  @human Ramène une image à la taille où elle sera vue, et la réencode. En cas
 *         d'échec (format exotique, image corrompue), rend l'original inchangé :
 *         une couverture lourde vaut mieux que pas de couverture. Rend aussi
 *         l'original si le réencodage ne fait pas gagner de place. */
export async function normaliserImage(buf: Buffer): Promise<Buffer> {
  try {
    const out = await sharp(buf)
      // rotate() sans argument applique l'orientation EXIF : sans ça une
      // couverture photographiée de travers resterait de travers.
      .rotate()
      .resize({ width: LARGEUR_MAX, height: HAUTEUR_MAX, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: QUALITE, mozjpeg: true, progressive: true })
      .toBuffer();
    return out.length < buf.length ? out : buf;
  } catch {
    return buf;
  }
}

/** @id infra.covers.download @do telecharger_image @role donnee @layer infra
 *  @human Télécharge, vérifie que c'est bien une image de taille crédible, la
 *         ramène à la taille d'affichage, et écrit le fichier par renommage
 *         atomique : un téléchargement interrompu ne laisse jamais un .jpg
 *         tronqué que le cache servirait pour toujours. */
async function download(isbn13: string, url: string): Promise<string | null> {
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { 'user-agent': 'miyukini-manga/0.1' }, redirect: 'follow' });
    if (!r.ok) return null;
    if (!(r.headers.get('content-type') || '').startsWith('image/')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    // Le seuil porte sur l'image RECUE : c'est elle qui trahit un GIF 1x1 ou une
    // vignette « pas d'image ». Apres normalisation, un petit fichier est
    // legitime — c'est meme le but.
    if (buf.length < TAILLE_MINIMALE || buf.length > TAILLE_MAXIMALE) return null;
    const image = await normaliserImage(buf);
    const tmp = `${coverFile(isbn13)}.${process.pid}.tmp`;
    await writeFile(tmp, image);
    renameSync(tmp, coverFile(isbn13));
    return coverFile(isbn13);
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}

// Un seul téléchargement à la fois par ISBN : l'ouverture de la collection
// demande trente couvertures d'un coup, et deux navigateurs peuvent demander la
// même. Sans ça, la même image serait téléchargée autant de fois.
const enVol = new Map<string, Promise<string | null>>();

// Un ISBN dont AUCUNE source n'a d'image est mis de côté un moment : sans ça,
// chaque affichage de la page relancerait trois requêtes vouées à l'échec, vers
// des hôtes qui n'y sont pour rien.
const echecs = new Map<string, number>();
const REPOS_APRES_ECHEC = 30 * 60 * 1000;

/** @id infra.covers.ensure @do garantir_couverture @role donnee @layer infra
 *  @human Le cœur du cache : rend le chemin disque de la couverture, en allant
 *         la chercher chez la première source qui en a une si elle n'y est pas
 *         encore. C'est la demande du navigateur qui remplit le cache, pas un
 *         travail de fond. */
export async function ensureCover(isbn13: string): Promise<string | null> {
  if (!isIsbn13(isbn13)) return null;
  const f = coverFile(isbn13);
  if (existsSync(f)) return f;

  const dejaEnCours = enVol.get(isbn13);
  if (dejaEnCours) return dejaEnCours;

  const echoue = echecs.get(isbn13);
  if (echoue && Date.now() - echoue < REPOS_APRES_ECHEC) return null;

  const p = (async () => {
    for (const url of await candidates(isbn13)) {
      const chemin = await download(isbn13, url);
      if (!chemin) continue;
      // On retient la source qui a effectivement livré l'image : si le fichier
      // est purgé un jour, on ira droit au but au lieu de rejouer les échecs.
      await rememberSource(isbn13, url).catch(() => {});
      echecs.delete(isbn13);
      return chemin;
    }
    echecs.set(isbn13, Date.now());
    return null;
  })().catch(() => null).finally(() => { enVol.delete(isbn13); });

  enVol.set(isbn13, p);
  return p;
}

// Nombre de téléchargements menés de front pendant un préchauffage. Six : assez
// pour que trente couvertures arrivent en quelques secondes, assez peu pour ne
// pas marteler la BnF ni saturer le lien pendant que l'app répond.
const FRONT = 6;

/** @id infra.covers.prewarm @do prechauffer_couvertures @role donnee @layer infra
 *  @human Met en cache une liste de couvertures SANS faire attendre personne :
 *         l'appelant rend sa réponse tout de suite, les images se téléchargent
 *         pendant que l'utilisateur lit la liste. Sans ça, chaque image était
 *         téléchargée au moment où le navigateur l'affichait — soit trente
 *         attentes visibles à l'ouverture de la collection. */
export function prewarmCovers(isbn13s: readonly string[]): void {
  const aFaire = [...new Set(isbn13s.filter(i => isIsbn13(i) && !hasCover(i)))];
  if (!aFaire.length) return;
  let i = 0;
  const ouvrier = async (): Promise<void> => {
    while (i < aFaire.length) {
      const isbn = aFaire[i++];
      await ensureCover(isbn).catch(() => null);
    }
  };
  // Volontairement non attendu : c'est un travail de fond, ses échecs sont sans
  // conséquence — la couverture sera simplement récupérée à la demande.
  void Promise.all(Array.from({ length: Math.min(FRONT, aFaire.length) }, ouvrier)).catch(() => {});
}

/** @id infra.covers.cache @do memoriser_et_pointer_local @role donnee @layer infra
 *  @human Retient la source d'un ISBN et renvoie son URL locale — sans rien
 *         télécharger : l'image sera récupérée à la première demande. Renvoie ''
 *         si on ne sait pas où la chercher, pour que l'appelant garde son repli. */
export async function cacheCover(isbn13: string, remoteUrl: string): Promise<string> {
  if (!isIsbn13(isbn13)) return '';
  const memorisee = await rememberSource(isbn13, remoteUrl);
  if (!memorisee && !hasCover(isbn13)) {
    const r = await getDb().select({ url: schema.coverSources.url }).from(schema.coverSources)
      .where(eq(schema.coverSources.isbn13, isbn13)).limit(1);
    if (!r[0]) return '';
  }
  return localCoverUrl(isbn13);
}

/** @id infra.covers.stat @do taille_couverture @role donnee @layer infra
 *  @human Taille du fichier de couverture (0 si absent) — utilitaire. */
export function coverSize(isbn13: string): number {
  try { return statSync(coverFile(isbn13)).size; } catch { return 0; }
}

/** @id infra.covers.forget @do oublier_couverture @role donnee @layer infra
 *  @human Retire l'image du disque pour qu'elle soit re-téléchargée à la
 *         prochaine demande — utile quand une source a livré une mauvaise image. */
export function forgetCover(isbn13: string): void {
  if (!isIsbn13(isbn13)) return;
  rmSync(coverFile(isbn13), { force: true });
  // Purger, c'est demander une nouvelle tentative : on ne fait pas attendre la
  // fin du repos accordé après un échec.
  echecs.delete(isbn13);
}
