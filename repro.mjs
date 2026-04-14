/**
 * Minimal reproduction: PGLite "could not open file" for partial index
 * when query runs through AsyncLocalStorage.run() on Linux x86_64.
 *
 * Run: node repro.mjs
 *
 * Expected: all queries succeed.
 * Actual (on GitHub Actions ubuntu-latest, Node 24):
 *   "could not open file "base/5/NNNNN": No such file or directory"
 *   on the query routed through AsyncLocalStorage.run().
 *
 * Works on: macOS ARM64, Docker ubuntu:24.04.
 */

import { PGlite } from '@electric-sql/pglite';
import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();

// ── 1. Boot PGLite and create schema ────────────────────────────────

const db = new PGlite();

// Create enough tables/indexes to force WASM memory growth.
// The real-world case has 61 migrations; we simulate the pressure
// with a batch of tables + indexes.
const DDL = [];
for (let i = 0; i < 40; i++) {
  DDL.push(`
    CREATE TABLE IF NOT EXISTS "filler_${i}" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "data" jsonb NOT NULL DEFAULT '{}',
      "status" text NOT NULL DEFAULT 'active',
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS "filler_${i}_status_idx" ON "filler_${i}" ("status");
    CREATE INDEX IF NOT EXISTS "filler_${i}_created_idx" ON "filler_${i}" ("created_at");
  `);
}

// The table under test — has a partial index.
DDL.push(`
  CREATE TABLE IF NOT EXISTS "items" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "category_id" uuid NOT NULL,
    "tier" text,
    "weight" integer NOT NULL DEFAULT 10000
  );

  CREATE TABLE IF NOT EXISTS "categories" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    "parent_id" text NOT NULL
  );

  CREATE INDEX "items_category_idx" ON "items" ("category_id");
  -- This partial index is the one that fails:
  CREATE INDEX "items_tier_idx" ON "items" ("category_id", "tier")
    WHERE "items"."tier" IS NOT NULL;
`);

console.log('Applying DDL (%d filler tables + items/categories)...', 40);
for (const stmt of DDL) {
  await db.exec(stmt);
}
console.log('DDL applied.');

// ── 2. Seed data ────────────────────────────────────────────────────

const catResult = await db.query(
  `INSERT INTO "categories" ("parent_id") VALUES ('parent-1') RETURNING "id"`
);
const categoryId = catResult.rows[0].id;

await db.query(
  `INSERT INTO "items" ("category_id", "tier", "weight") VALUES ($1, 'T1', 10000)`,
  [categoryId]
);
console.log('Seeded 1 category + 1 item.');

// ── 3. The query that fails ─────────────────────────────────────────

const QUERY = `
  SELECT count(*)::int AS cnt FROM "items"
  INNER JOIN "categories" ON "items"."category_id" = "categories"."id"
  WHERE "categories"."parent_id" = $1
`;

// Direct query — always works.
console.log('\n--- Direct query (no AsyncLocalStorage) ---');
try {
  const r = await db.query(QUERY, ['parent-1']);
  console.log('OK: count =', r.rows[0].cnt);
} catch (err) {
  console.error('FAIL (direct):', err.message);
}

// Query through AsyncLocalStorage.run() with multiple await points
// to simulate an HTTP framework's async middleware chain.
console.log('\n--- Query through AsyncLocalStorage.run() ---');
try {
  await als.run({ requestId: 'test-1' }, async () => {
    // Simulate middleware await points
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 1));

    const r = await db.query(QUERY, ['parent-1']);
    console.log('OK: count =', r.rows[0].cnt);
  });
} catch (err) {
  console.error('FAIL (AsyncLocalStorage):', err.message);
}

// Query through nested AsyncLocalStorage.run() — deeper async chain.
console.log('\n--- Query through nested AsyncLocalStorage.run() ---');
try {
  await als.run({ requestId: 'test-2' }, async () => {
    await Promise.resolve();

    await als.run({ requestId: 'test-2-inner' }, async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 1));
      await Promise.resolve();

      const r = await db.query(QUERY, ['parent-1']);
      console.log('OK: count =', r.rows[0].cnt);
    });
  });
} catch (err) {
  console.error('FAIL (nested AsyncLocalStorage):', err.message);
}

// Multiple sequential queries through ALS — stress the VFS.
console.log('\n--- 10 sequential queries through AsyncLocalStorage.run() ---');
let failures = 0;
for (let i = 0; i < 10; i++) {
  try {
    await als.run({ requestId: `batch-${i}` }, async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 1));
      const r = await db.query(QUERY, ['parent-1']);
      if (i === 0 || i === 9) console.log(`  [${i}] OK: count =`, r.rows[0].cnt);
    });
  } catch (err) {
    failures++;
    if (failures <= 3) console.error(`  [${i}] FAIL:`, err.message);
  }
}
if (failures > 0) {
  console.error(`  ${failures}/10 queries failed.`);
} else {
  console.log('  All 10 queries succeeded.');
}

await db.close();
console.log('\nDone.');
