/*
 * @id      infra.db.schema
 * @do      refleter_schema_postgres
 * @role    donnee
 * @layer   infra
 * @human   Reflet Drizzle du schéma PostgreSQL réel de Manga Shelf. La source de
 *          vérité du schéma en base reste les fichiers migrations/*.sql appliqués
 *          par server/migrate.ts : ce module DÉCRIT ce qui existe (tables,
 *          colonnes, types, defaults), il ne modifie pas la base. On ne lance
 *          jamais `drizzle-kit push/generate` contre la base de production.
 *
 *          Tables reflétées : users, items, loans, metadata_cache, cover_sources,
 *          catalog, _migrations (registre des migrations).
 */
import { sql } from 'drizzle-orm';
import {
  pgTable, bigint, integer, text, boolean, date, jsonb, timestamp, index, uniqueIndex, check,
} from 'drizzle-orm/pg-core';

// migrations/001_init.sql — comptes.
export const users = pgTable('users', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  email: text('email').notNull().unique(),
  passHash: text('pass_hash').notNull(),
  salt: text('salt').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// migrations/001_init.sql (+ 002 author, 003 fiche, 004 reading, 005 illustrator).
// Tome possédé ou souhaité d'un user. Une colonne DATE (release_date) : le pool
// pg (server/db.ts) renvoie les DATE en texte « AAAA-MM-JJ », d'où mode 'string'.
export const items = pgTable('items', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  userId: bigint('user_id', { mode: 'number' }).notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  isbn13: text('isbn13').notNull(),
  seriesTitle: text('series_title').notNull().default(''),
  volumeNo: integer('volume_no'),
  title: text('title').notNull().default(''),
  coverUrl: text('cover_url').notNull().default(''),
  summary: text('summary').notNull().default(''),
  status: text('status').notNull().default('owned'),
  releaseDate: date('release_date', { mode: 'string' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  author: text('author').notNull().default(''),       // 002_author
  publisher: text('publisher').notNull().default(''),  // 003_fiche
  pages: integer('pages'),                             // 003_fiche
  isRead: boolean('is_read').notNull().default(false), // 004_reading
  illustrator: text('illustrator').notNull().default(''), // 005_illustrator
}, (t) => [
  check('items_status_check', sql`${t.status} IN ('owned','wanted')`),
  uniqueIndex('items_user_id_isbn13_key').on(t.userId, t.isbn13),
  index('items_user_idx').on(t.userId),
]);

// migrations/001_init.sql — prêts d'un tome.
export const loans = pgTable('loans', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  itemId: bigint('item_id', { mode: 'number' }).notNull()
    .references(() => items.id, { onDelete: 'cascade' }),
  borrowerName: text('borrower_name').notNull(),
  lentAt: timestamp('lent_at', { withTimezone: true }).notNull().defaultNow(),
  returnedAt: timestamp('returned_at', { withTimezone: true }),
}, (t) => [
  index('loans_item_idx').on(t.itemId),
]);

// migrations/001_init.sql — cache des fiches ISBN (réponse normalisée BookMeta).
export const metadataCache = pgTable('metadata_cache', {
  isbn13: text('isbn13').primaryKey(),
  payload: jsonb('payload').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

// migrations/006_cover_sources.sql — provenance des couvertures.
export const coverSources = pgTable('cover_sources', {
  isbn13: text('isbn13').primaryKey(),
  url: text('url').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// migrations/007_catalog.sql — catalogue local auto-constitué. release_date est
// ici du TEXTE (et non une DATE), conformément au SQL.
export const catalog = pgTable('catalog', {
  isbn13: text('isbn13').primaryKey(),
  seriesTitle: text('series_title').notNull().default(''),
  volumeNo: integer('volume_no'),
  title: text('title').notNull().default(''),
  author: text('author').notNull().default(''),
  releaseDate: text('release_date').notNull().default(''),
  source: text('source').notNull().default(''),
  seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('catalog_series_trgm').using('gin', sql`${t.seriesTitle} gin_trgm_ops`),
  index('catalog_title_trgm').using('gin', sql`${t.title} gin_trgm_ops`),
  index('catalog_author_trgm').using('gin', sql`${t.author} gin_trgm_ops`),
  index('catalog_series_vol').on(t.seriesTitle, t.volumeNo),
]);

// server/migrate.ts — registre des migrations déjà appliquées.
export const migrations = pgTable('_migrations', {
  name: text('name').primaryKey(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
});
