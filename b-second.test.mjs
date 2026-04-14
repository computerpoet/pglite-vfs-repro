/**
 * Test file B — runs second (alphabetical order in vitest).
 * Creates its own PGLite instance, queries through AsyncLocalStorage.run()
 * to simulate an HTTP framework's async middleware chain.
 *
 * On GitHub Actions ubuntu-latest (Linux x86_64), the query through
 * AsyncLocalStorage fails with:
 *   "could not open file "base/5/NNNNN": No such file or directory"
 *
 * The same query executed directly (without AsyncLocalStorage) succeeds.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createTestDb, QUERY } from './setup.mjs';

const als = new AsyncLocalStorage();

/**
 * Simulates what HTTP frameworks like Hono/Express do:
 * run the handler inside AsyncLocalStorage.run() with multiple
 * await points in the middleware chain before the DB query executes.
 */
async function simulateMiddlewareQuery(db, query, params) {
  return als.run({ requestId: crypto.randomUUID() }, async () => {
    // Simulate middleware await points (auth, logging, parsing, etc.)
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    await Promise.resolve();

    // The actual DB query — this is where the VFS error occurs.
    return db.query(query, params);
  });
}

describe('File B — queries through AsyncLocalStorage', () => {
  let db;

  beforeAll(async () => {
    const env = await createTestDb();
    db = env.db;
  }, 30000);

  it('direct query still works', async () => {
    const r = await db.query(QUERY, ['p1']);
    expect(r.rows[0].cnt).toBe(1);
  });

  it('query through AsyncLocalStorage.run()', async () => {
    const r = await simulateMiddlewareQuery(db, QUERY, ['p1']);
    expect(r.rows[0].cnt).toBe(1);
  });

  it('multiple queries through AsyncLocalStorage.run()', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await simulateMiddlewareQuery(db, QUERY, ['p1']);
      expect(r.rows[0].cnt).toBe(1);
    }
  });
});
