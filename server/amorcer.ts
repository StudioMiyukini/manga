/*
 * @id      domain.amorcer
 * @do      amorcer_catalogue
 * @role    orchestration
 * @layer   domain
 * @human   Remplit le catalogue local, les fiches complètes et le cache des
 *          couvertures pour les grandes séries, sans attendre qu'un utilisateur
 *          les cherche. Une base vide donne une app lente et des cases grises :
 *          on paie l'aller-retour une fois, ici, plutôt qu'à chaque visite.
 *
 *          Lancer :  npm run amorcer
 *                    npm run amorcer -- --series="One Piece" --fiches=40
 *                    npm run amorcer -- --sans-fiches      (catalogue + images)
 */
import { searchAndFeed, searchLocal, catalogueStats } from './catalogue.ts';
import { lookupIsbn } from './metadata.ts';
import { ensureCover, hasCover } from './covers.ts';
import { pool } from './db.ts';

// Les vingt séries de manga les plus vendues en France, d'après les classements
// 2025 de Livres Hebdo / NielsenIQ-GfK, ActuaLitté et Journal du Japon. C'est un
// point de départ, pas une vérité : la liste se modifie à la main, et de toute
// façon le catalogue s'enrichit ensuite tout seul au fil des recherches.
export const TOP_SERIES = [
  'One Piece',
  'Spy x Family',
  'My Hero Academia',
  'Shangri-La Frontier',
  'Blue Lock',
  'Jujutsu Kaisen',
  'Demon Slayer',
  'Dandadan',
  'Naruto',
  'Chainsaw Man',
  'Dragon Ball',
  "L'Attaque des Titans",
  'Kaiju No. 8',
  'Sakamoto Days',
  'Tokyo Revengers',
  'One Punch Man',
  'Frieren',
  'Bleach',
  'Hunter x Hunter',
  'Fairy Tail',
];

// Bornes de politesse. Les catalogues publics tolerent mal une rafale : la
// premiere version de ce script a lance quatre requetes de front et la BnF a
// coupe des la premiere serie, laissant les dix-neuf suivantes a zero. On avance
// donc a deux, avec une pause franche entre les series.
const FRONT_FICHES = 2;
const PAUSE_ENTRE_SERIES = 1500;
// Trois series consecutives sans le moindre resultat distant : ce n'est plus la
// requete qui est en cause, c'est la source. On s'arrete au lieu de derouler la
// liste en silence — un amorcage qui rend « 0 » vingt fois de suite doit le dire.
const ECHECS_AVANT_ABANDON = 3;

function arg(nom: string): string | null {
  const p = process.argv.find(a => a.startsWith(`--${nom}=`));
  return p ? p.slice(nom.length + 3) : null;
}
const aOption = (nom: string): boolean => process.argv.includes(`--${nom}`);
const dors = (ms: number) => new Promise(r => setTimeout(r, ms));

/** @id domain.amorcer.serie @do amorcer_une_serie @role orchestration @layer domain
 *  @human Une série : chercher ses tomes, les déposer au catalogue, retenir la
 *         provenance des couvertures, puis compléter les fiches. Rend le compte
 *         de ce qui a été appris, pour que la sortie dise quelque chose. */
async function amorcerSerie(serie: string, maxFiches: number, avecFiches: boolean) {
  const avant = (await searchLocal(serie, 500).catch(() => [])).length;
  // searchAndFeed fait deja tout le travail commun avec l'app : interroger la
  // BnF, retomber sur Google si elle est muette, deposer au catalogue, retenir
  // la provenance des couvertures. L'amorcage n'est qu'un appelant de plus.
  const hits = await searchAndFeed(serie, 'fr', { attendreEcriture: true }).catch(() => []);
  const apres = await searchLocal(serie, 500).catch(() => []);
  const nouveaux = Math.max(0, apres.length - avant);
  const isbns = [...new Set([...hits, ...apres].map(h => h.isbn13))];

  // Couvertures : en parallèle borné, c'est le gros du temps gagné.
  let images = 0;
  await enParallele(isbns.filter(i => !hasCover(i)), FRONT_FICHES, async isbn => {
    if (await ensureCover(isbn)) images++;
  });

  // Fiches : lookupIsbn ecrit dans metadata_cache. Couteux (deux sources par
  // ISBN), donc borne et optionnel.
  //
  // Une fiche FR n'est CONSERVEE que si elle porte un synopsis : la BnF n'en a
  // pas, Google est la seule source, et figer une fiche sans resume empecherait
  // de le recuperer plus tard. On compte donc les deux — consultees et
  // conservees — sinon le rapport d'amorcage annoncerait des fiches qui ne sont
  // pas en base.
  let consultees = 0, conservees = 0;
  if (avecFiches) {
    await enParallele(isbns.slice(0, maxFiches), FRONT_FICHES, async isbn => {
      const m = await lookupIsbn(isbn).catch(() => null);
      if (!m || m.source === 'none') return;
      consultees++;
      if (m.summary) conservees++;
    });
  }
  return { trouves: hits.length, nouveaux, isbns: isbns.length, images, consultees, conservees };
}

/** @id domain.amorcer.parallele @do borner_le_front @role orchestration @layer domain
 *  @human Exécute une tâche sur chaque élément, N de front. Sans borne on
 *         ouvrirait deux cents requêtes d'un coup et les sources couperaient. */
async function enParallele<T>(items: readonly T[], front: number, faire: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  const ouvrier = async () => { while (i < items.length) await faire(items[i++]).catch(() => {}); };
  await Promise.all(Array.from({ length: Math.min(front, items.length) }, ouvrier));
}

/** @id domain.amorcer.main @do executer_amorcage @role orchestration @layer domain
 *  @human Point d'entrée : parcourt les séries demandées et rend compte série
 *         par série, puis l'état global du catalogue. */
async function main(): Promise<void> {
  const filtre = arg('series');
  const series = filtre ? [filtre] : TOP_SERIES;
  const maxFiches = Number(arg('fiches') ?? 30);
  const avecFiches = !aOption('sans-fiches');

  const avant = await catalogueStats();
  console.log(`[amorcage] depart : ${avant.tomes} tomes, ${avant.series} series, ${avant.fiches} fiches, ${avant.couvertures} couvertures connues`);
  console.log(`[amorcage] ${series.length} serie(s), fiches ${avecFiches ? `oui (max ${maxFiches}/serie)` : 'non'}\n`);

  let muettes = 0;
  for (const [n, serie] of series.entries()) {
    const t0 = Date.now();
    try {
      const r = await amorcerSerie(serie, maxFiches, avecFiches);
      muettes = r.trouves ? 0 : muettes + 1;
      console.log(
        `${String(n + 1).padStart(2)}/${series.length} ${serie.padEnd(22)} ` +
        `catalogue ${String(r.isbns).padStart(3)} tomes (+${r.nouveaux}) · ` +
        `${String(r.images).padStart(3)} couvertures · ` +
        `fiches ${String(r.conservees).padStart(3)}/${String(r.consultees).padStart(3)} · ${((Date.now() - t0) / 1000).toFixed(1)}s` +
        (r.trouves ? '' : '  (aucun resultat distant)'));
    } catch (e) {
      muettes++;
      console.log(`${String(n + 1).padStart(2)}/${series.length} ${serie.padEnd(22)} echec : ${(e as Error).message}`);
    }
    if (muettes >= ECHECS_AVANT_ABANDON) {
      console.log(`
[amorcage] ARRET : ${muettes} series de suite sans aucun resultat distant.`);
      console.log('[amorcage] les sources ne repondent plus (BnF injoignable, ou quota Google epuise).');
      console.log("[amorcage] relancer plus tard : le catalogue deja constitue est conserve, rien n'est perdu.");
      break;
    }
    await dors(PAUSE_ENTRE_SERIES);
  }

  const apres = await catalogueStats();
  console.log(`\n[amorcage] arrivee : ${apres.tomes} tomes (+${apres.tomes - avant.tomes}), ` +
    `${apres.series} series, ${apres.fiches} fiches (+${apres.fiches - avant.fiches}), ` +
    `${apres.couvertures} couvertures (+${apres.couvertures - avant.couvertures})`);
  await pool.end();
}

main().catch(e => { console.error('[amorcage] echec :', e.message); process.exit(1); });
