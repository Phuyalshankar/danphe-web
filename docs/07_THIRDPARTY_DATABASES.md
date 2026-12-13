# Third-Party Database Support

Danphe-Web has a built-in zero-dependency engine (**TitanDB**, binary WAL) and
optional adapters for external databases through one async API:

```js
const { createDatabase } = require('danphe-web').ExternalDB;
// or: const { createDatabase } = require('./src/database/ExternalDB');

const db = await createDatabase({ type: 'sqlite', filePath: './data/app.sqlite' });
// const db = await createDatabase({ type: 'mongodb', url: process.env.DANPHE_MONGO_URL });
// const db = await createDatabase({ type: 'postgres', url: process.env.DANPHE_DB_URL });
// const db = await createDatabase({ type: 'mysql', url: process.env.DANPHE_DB_URL });
// const db = await createDatabase({ type: 'titan' }); // default, zero-dependency

await db.put('items', { id: 1, name: 'A' });
await db.get('items', 1);                 // doc | null
await db.find('items');                   // doc[]
await db.query('items', { room: 'r1' });  // exact filter, or predicate fn
await db.update('items', 1, { name: 'B' });
await db.remove('items', 1);              // boolean
await db.close();
```

## Backends

| Type | Driver | Install | Notes |
|---|---|---|---|
| `titan` (default) | built-in | — | Binary WAL, sync `fdatasync`, works offline & on native |
| `sqlite` | `node:sqlite` (Node ≥ 22.5) or `better-sqlite3` | built-in / `npm i better-sqlite3` | Local SQL file, one table per collection |
| `mongodb` | `mongodb` | `npm install mongodb` | Document DB, server-side only |
| `postgres` | `pg` | `npm install pg` | `JSONB` doc column per collection table |
| `mysql` | `mysql2` | `npm install mysql2` | `JSON` doc column per collection table |

SQL backends store documents as parameterized rows
(`id TEXT PK, data JSON, created_at, updated_at`) — no string interpolation,
so hostile ids/values cannot inject SQL. Collection names must match
`[A-Za-z0-9_]+`.

## When to use which

- **TitanDB** — default. Zero install, offline-first, matches the native
  runtime model (`D:\danphe-telecom` uses the same WAL approach).
- **SQLite** — local production file DB with real SQL backup tooling,
  zero install on modern Node.
- **MongoDB / PostgreSQL / MySQL** — when an external/shared DB already
  exists (multi-process, cloud managed DB). Server-side only: browser and
  native `.dolp` runtimes cannot load these drivers; keep TitanDB/SQLite
  there and sync at the app-logic layer if needed.

Missing drivers fail fast with an install hint, e.g.
`Third-party DB driver missing. Install with: npm install mongodb` —
the framework itself never breaks.
