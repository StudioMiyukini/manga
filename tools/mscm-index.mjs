// @id      outil.mscm
// @do      construire_index_mscm
// @role    outil
// @layer   outil
// @human   Reconstruit l'index du balisage MSCM depuis les commentaires @id du
//          code, et vérifie l'intégrité : unicité, champs requis, pas d'orphelin.
//
//   node tools/mscm-index.mjs           écrit l'index et échoue si intégrité KO
//   node tools/mscm-index.mjs --check   vérifie seulement (CI)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const SCAN = ['shared', 'server', 'src', 'tools', 'migrations'];
const EXT = new Set(['.ts', '.tsx', '.mjs', '.js', '.sql']);

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (EXT.has(extname(p))) out.push(p);
  }
  return out;
}

// Un bloc MSCM = les lignes @id..@human proches. On lit @id/@do/@role/@layer/@human.
function parseFile(file) {
  const text = readFileSync(file, 'utf8');
  const units = [];
  // La balise doit être ancrée à un commentaire (*, //, --) pour ne pas capter
  // une occurrence de code ou de chaîne.
  const re = /(?:\*|\/\/|--)\s*@id\s+([^\s*]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const id = m[1];
    const window = text.slice(m.index, m.index + 600);
    const field = (name) => {
      const mm = new RegExp('@' + name + '\\s+([^\\n*][^\\n]*)').exec(window);
      return mm ? mm[1].trim() : '';
    };
    units.push({ id, do: field('do'), role: field('role'), layer: field('layer'),
      human: field('human'), file: relative(ROOT, file).replace(/\\/g, '/') });
  }
  return units;
}

const files = SCAN.flatMap(d => { try { return walk(join(ROOT, d)); } catch { return []; } });
const units = files.flatMap(parseFile);

// ---- intégrité ----
const errors = [];
const seen = new Map();
for (const u of units) {
  if (seen.has(u.id)) errors.push(`@id dupliqué : ${u.id} (${u.file} et ${seen.get(u.id)})`);
  else seen.set(u.id, u.file);
  if (!u.do) errors.push(`@do manquant pour ${u.id} (${u.file})`);
}
const ids = new Set(units.map(u => u.id));
// Orphelin : un @id à plusieurs segments dont le parent (préfixe) est lui-même
// à plusieurs segments et n'existe nulle part. Les racines à un seul segment
// (shared, server, ui.client…) sont des espaces de noms implicites.
for (const u of units) {
  const parent = u.id.split('.').slice(0, -1).join('.');
  if (parent.includes('.') && !ids.has(parent)) {
    // toléré si un autre id partage ce préfixe (l'espace de noms existe)
    const nsExists = [...ids].some(x => x.startsWith(parent + '.') && x !== u.id);
    if (!nsExists) errors.push(`orphelin : ${u.id} — parent ${parent} absent (${u.file})`);
  }
}

// ---- rendu ----
const byLayer = {};
for (const u of units.sort((a, b) => a.id.localeCompare(b.id))) {
  (byLayer[u.layer || '—'] ??= []).push(u);
}
let md = `# Index MSCM — @miyu/manga\n\n> Reconstruit par \`tools/mscm-index.mjs\`. ${units.length} unités.\n> Ne pas éditer à la main : régénérer après toute modification du code.\n\n`;
for (const layer of Object.keys(byLayer).sort()) {
  md += `## couche \`${layer}\`\n\n`;
  for (const u of byLayer[layer]) {
    md += `- \`${u.id}\` · **${u.do}** _(${u.role})_ — ${u.human}  \n  \`${u.file}\`\n`;
  }
  md += '\n';
}

const OUT = join(ROOT, '..', '..', '.mip', 'sequences', '2026-08-23-manga-shelf', 'gpi', 'mscm-index.md');

if (errors.length) {
  console.error('MSCM — intégrité KO :');
  for (const e of errors) console.error('  ✖ ' + e);
  process.exit(1);
}
if (!process.argv.includes('--check')) {
  writeFileSync(OUT, md);
  console.log(`MSCM OK — ${units.length} unités, index écrit dans ${relative(join(ROOT, '..', '..'), OUT).replace(/\\/g, '/')}`);
} else {
  console.log(`MSCM OK — ${units.length} unités, intégrité vérifiée.`);
}
