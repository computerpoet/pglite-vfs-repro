# PGLite VFS Reproduction

Minimal reproduction for [electric-sql/pglite#974](https://github.com/electric-sql/pglite/issues/974).

## Bug

PGLite v0.4.4 fails with `could not open file "base/5/NNNNN"` when:

1. The schema has many tables (50+) with indexes — enough to stress the Emscripten VFS
2. A table has a **partial index** (`WHERE column IS NOT NULL`)
3. The query is executed through `AsyncLocalStorage.run()` (simulating HTTP middleware)
4. Tests run under **vitest** with `pool: 'forks'`
5. Environment is **GitHub Actions `ubuntu-latest`** (Linux x86_64)

The same query succeeds when executed directly (without `AsyncLocalStorage`).

## Reproduction

```bash
npm install
npx vitest run
```

Or push to GitHub and let the Actions workflow run.

## Expected

All 5 tests pass.

## Actual (on GitHub Actions)

`b-second.test.mjs` fails with:

```
could not open file "base/5/NNNNN": No such file or directory
```

The query through `AsyncLocalStorage.run()` fails. The direct query in the same file succeeds.

## What works

- macOS ARM64 (local) — all tests pass
- Docker `ubuntu:24.04` — all tests pass
- Direct queries (no `AsyncLocalStorage`) — always pass

## Stack

- `@electric-sql/pglite` v0.4.4 with `memory://`
- vitest 4.x, `pool: 'forks'`
- Node 24, GitHub Actions `ubuntu-latest`
