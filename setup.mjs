/**
 * Shared PGLite setup: creates a schema heavy enough to stress the
 * Emscripten VFS, including a table with a partial index.
 *
 * Each test file calls createTestDb() independently — no shared state
 * between vitest fork workers.
 */

import { PGlite } from '@electric-sql/pglite';

export async function createTestDb() {
  const db = new PGlite('memory://');

  // Create 50 tables with indexes to simulate a real migration history.
  // This forces WASM memory growth during schema setup.
  for (let i = 0; i < 50; i++) {
    await db.exec(`
      CREATE TABLE "t${i}" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "ref_id" uuid,
        "status" text NOT NULL DEFAULT 'active',
        "data" jsonb NOT NULL DEFAULT '{}',
        "amount" numeric(20, 6),
        "created_at" timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX "t${i}_status_idx" ON "t${i}" ("status");
      CREATE INDEX "t${i}_ref_idx" ON "t${i}" ("ref_id");
      CREATE INDEX "t${i}_created_idx" ON "t${i}" ("created_at");
    `);
  }

  // The tables under test — one with a partial index.
  await db.exec(`
    CREATE TABLE "categories" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "parent_id" text NOT NULL
    );

    CREATE TABLE "items" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "category_id" uuid NOT NULL REFERENCES "categories"("id"),
      "tier" text,
      "weight" integer NOT NULL DEFAULT 10000
    );

    CREATE INDEX "items_category_idx" ON "items" ("category_id");
    CREATE UNIQUE INDEX "items_cat_tier_unique" ON "items" ("category_id", "tier")
      WHERE "items"."tier" IS NOT NULL;
  `);

  // Seed one row.
  const cat = await db.query(
    `INSERT INTO "categories" ("parent_id") VALUES ('p1') RETURNING "id"`
  );
  const catId = cat.rows[0].id;
  await db.query(
    `INSERT INTO "items" ("category_id", "tier", "weight") VALUES ($1, 'T1', 10000)`,
    [catId]
  );

  return { db, catId };
}

/** The query that touches the partial-index table. */
export const QUERY = `
  SELECT count(*)::int AS cnt FROM "items"
  INNER JOIN "categories" ON "items"."category_id" = "categories"."id"
  WHERE "categories"."parent_id" = $1
`;
