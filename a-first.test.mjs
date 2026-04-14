/**
 * Test file A — runs first (alphabetical order in vitest).
 * Creates its own PGLite instance, queries directly. Should always pass.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createTestDb, QUERY } from './setup.mjs';

describe('File A — direct queries', () => {
  let db;

  beforeAll(async () => {
    const env = await createTestDb();
    db = env.db;
  }, 30000);

  it('direct query works', async () => {
    const r = await db.query(QUERY, ['p1']);
    expect(r.rows[0].cnt).toBe(1);
  });

  it('multiple direct queries work', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await db.query(QUERY, ['p1']);
      expect(r.rows[0].cnt).toBe(1);
    }
  });
});
