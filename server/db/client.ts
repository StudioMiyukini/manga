/*
 * @id      infra.db.client
 * @do      fournir_client_drizzle
 * @role    donnee
 * @layer   infra
 * @human   Client Drizzle construit sur le MÊME pool pg que server/db.ts — même
 *          chaîne de connexion (MANGA_DATABASE_URL), mêmes bornes de temps, mêmes
 *          parsers de type (la DATE reste une chaîne « AAAA-MM-JJ »). Drizzle est
 *          la couche unifiante de typage par-dessus pg ; le SQL brut (query/pool)
 *          reste disponible pour les requêtes complexes (FTS, agrégats, unnest,
 *          DDL de migrate.ts). Initialisation paresseuse comme getPool() : importer
 *          ce module n'ouvre aucune connexion tant qu'aucune requête n'est émise.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { getPool } from '../db.ts';
import * as schema from './schema.ts';

let _db: NodePgDatabase<typeof schema> | null = null;

/** @id infra.db.client.get @do ouvrir_client @role donnee @layer infra
 *  @human Renvoie le client Drizzle, créé à la première demande sur le pool pg
 *         partagé. Mémoïsé : une seule instance par process. */
export function getDb(): NodePgDatabase<typeof schema> {
  if (_db) return _db;
  _db = drizzle(getPool(), { schema });
  return _db;
}

export { schema };
