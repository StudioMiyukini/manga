/*
 * @id     infra.db.drizzle_config
 * @do     define_config
 * @role   config
 * @layer  infra
 * @human  Config Drizzle Kit — inspection/génération du schéma PostgreSQL de
 *         Manga Shelf. Le schéma réel est posé par migrations/*.sql (appliquées
 *         par server/migrate.ts) ; drizzle-kit sert à `db:studio` et à produire
 *         des migrations versionnées si besoin. NE PAS lancer `push`/`generate`
 *         contre la base de production (miyu-db) : c'est gated.
 *
 *         L'app lit MANGA_DATABASE_URL (et non DATABASE_URL) ; on accepte les
 *         deux pour pouvoir cibler une base jetable locale sans toucher au .env.
 */
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.MANGA_DATABASE_URL
      || process.env.DATABASE_URL
      || 'postgres://manga:manga@127.0.0.1:54330/manga',
  },
  verbose: true,
  strict: true,
});
