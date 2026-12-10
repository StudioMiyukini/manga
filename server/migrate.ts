/*
 * @id      infra.db.migrate
 * @do      appliquer_migrations
 * @role    donnee
 * @layer   infra
 * @human   Applique les fichiers SQL de migrations/ dans l'ordre, une seule fois
 *          chacun, en tenant un registre des migrations déjà passées.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, query } from './db.ts';

const here = dirname(fileURLToPath(import.meta.url));
// En dev le module tourne depuis server/ ; bundlé, depuis server/dist/. Le
// dossier migrations/ est à la racine de l'app dans les deux cas.
const MIG_DIR = [resolve(here, '..', 'migrations'), resolve(here, '..', '..', 'migrations')]
  .find(existsSync) || join(here, '..', 'migrations');

/** @id infra.db.migrate.run @do jouer_migrations @role donnee @layer infra
 *  @human Crée la table de suivi, puis applique chaque .sql non encore joué. */
export async function migrate(): Promise<string[]> {
  await query(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const done = new Set(
    (await query<{ name: string }>('SELECT name FROM _migrations')).rows.map(r => r.name),
  );
  const files = readdirSync(MIG_DIR).filter(f => f.endsWith('.sql')).sort();
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(MIG_DIR, f), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _migrations(name) VALUES ($1)', [f]);
      await client.query('COMMIT');
      applied.push(f);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
  return applied;
}

// Exécution directe en CLI uniquement : `tsx server/migrate.ts` (ou migrate.mjs/.js).
// On teste le BASENAME du point d'entrée, pas `import.meta.url === file://argv[1]` :
// une fois `index.ts` bundlé par esbuild en `server/dist/server.mjs`, migrate.ts est
// inliné et son `import.meta.url` devient celui du bundle = argv[1] → l'ancienne
// condition se déclenchait au boot du serveur et fermait le pool (pool.end()),
// cassant toutes les requêtes DB. Le basename ne matche que l'exécution CLI réelle.
const __migrateEntry = (process.argv[1] ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
if (__migrateEntry === 'migrate.ts' || __migrateEntry === 'migrate.mjs' || __migrateEntry === 'migrate.js') {
  migrate()
    .then(a => { console.log(a.length ? `[manga] migrations appliquées : ${a.join(', ')}` : '[manga] rien à migrer'); return pool.end(); })
    .catch(e => { console.error('[manga] échec migration :', e.message); process.exit(1); });
}
