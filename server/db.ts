/*
 * @id      infra.db
 * @do      fournir_acces_postgres
 * @role    donnee
 * @layer   infra
 * @human   Pool PostgreSQL partagé et helper de requête typé. Aucun secret en
 *          dur : la chaîne de connexion vient de l'environnement. Initialisation
 *          paresseuse pour que les modules purs restent importables sans base.
 */
import pg from 'pg';

// Les colonnes DATE (OID 1082) sont renvoyées telles quelles (« AAAA-MM-JJ »),
// sans conversion en Date JS — sinon le fuseau décale l'affichage d'un jour.
pg.types.setTypeParser(1082, (v) => v);

let _pool: pg.Pool | null = null;

/** @id infra.db.pool @do ouvrir_pool @role donnee @layer infra
 *  @human Crée le pool à la première requête ; échoue clairement si l'URL manque. */
export function getPool(): pg.Pool {
  if (_pool) return _pool;
  const url = process.env.MANGA_DATABASE_URL;
  if (!url) throw new Error('MANGA_DATABASE_URL manquant — voir .env.example');
  // Bornes de temps : une base gelée doit faire échouer la requête (→ 500 via
  // le filet d'erreurs), jamais suspendre la requête HTTP indéfiniment.
  _pool = new pg.Pool({
    connectionString: url, max: 10, idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000, query_timeout: 8000, statement_timeout: 10000,
  });
  return _pool;
}

// Compat : certains modules importent `pool` directement (migrate).
export const pool = { connect: () => getPool().connect(), end: () => (_pool ? _pool.end() : Promise.resolve()) };

/** @id infra.db.query @do executer_requete @role donnee @layer infra
 *  @human Requête paramétrée. On ne concatène jamais de valeur dans le SQL. */
export function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string, params: readonly unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return getPool().query<T>(text, params as unknown[]);
}
