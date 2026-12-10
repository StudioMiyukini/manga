/*
 * @id      infra.covers.recomprimer
 * @do      recomprimer_cache_couvertures
 * @role    orchestration
 * @layer   infra
 * @human   Applique aux couvertures DÉJÀ en cache la normalisation que subissent
 *          désormais les nouvelles. Sans ce passage, les images téléchargées
 *          avant resteraient en pleine résolution : sur ce cache-ci, 97 fichiers
 *          sur 358 pesaient 86 % des 52 Mo.
 *
 *          Lancer :  npm run recomprimer
 *                    npm run recomprimer -- --essai     (ne réécrit rien)
 *                    npm run recomprimer -- --seuil=100 (ko, défaut 60)
 */
import { readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { coverFile, normaliserImage } from './covers.ts';

function arg(nom: string): string | null {
  const p = process.argv.find(a => a.startsWith(`--${nom}=`));
  return p ? p.slice(nom.length + 3) : null;
}
const ko = (n: number) => Math.round(n / 1024);
const mo = (n: number) => (n / 1048576).toFixed(1);

/** @id infra.covers.recomprimer.main @do parcourir_cache @role orchestration @layer infra
 *  @human Parcourt le cache, normalise ce qui dépasse le seuil, et rend compte.
 *         Écriture par renommage atomique, comme le téléchargement : une image
 *         servie pendant le passage n'est jamais lue à moitié réécrite. */
async function main(): Promise<void> {
  const essai = process.argv.includes('--essai');
  const seuil = Number(arg('seuil') ?? 60) * 1024;

  // coverFile() donne le chemin d'un ISBN : on remonte le dossier depuis lui,
  // plutôt que de redéclarer où vit le cache.
  const dir = join(coverFile('0000000000000'), '..');
  const fichiers = readdirSync(dir).filter(f => /^[0-9]{13}\.jpg$/.test(f));

  let vus = 0, reecrits = 0, avant = 0, apres = 0, inchanges = 0;
  for (const f of fichiers) {
    const chemin = join(dir, f);
    const taille = statSync(chemin).size;
    vus++;
    if (taille <= seuil) { avant += taille; apres += taille; continue; }

    const src = readFileSync(chemin);
    const out = await normaliserImage(src);
    avant += taille;
    if (out.length >= taille) { apres += taille; inchanges++; continue; }
    apres += out.length;
    reecrits++;
    console.log(`  ${f}  ${ko(taille)} ko -> ${ko(out.length)} ko  (-${Math.round(100 - 100 * out.length / taille)} %)`);
    if (essai) continue;
    const tmp = `${chemin}.${process.pid}.tmp`;
    await writeFile(tmp, out);
    renameSync(tmp, chemin);
  }

  console.log(`\n${vus} fichiers examines, ${reecrits} reecrits, ${inchanges} laisses tels quels (deja optimaux)`);
  console.log(`cache : ${mo(avant)} Mo -> ${mo(apres)} Mo  (-${Math.round(100 - 100 * apres / avant)} %)`);
  if (essai) console.log('(essai : rien n\'a ete ecrit)');
}

main().catch(e => { console.error('[recompression] echec :', e.message); process.exit(1); });
