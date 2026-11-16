import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import path from "node:path";
import * as schema from "./schema";

export type DB = BetterSQLite3Database<typeof schema>;

const DB_PATH = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data.db");

// One client per process, kept on globalThis so Next.js hot reload doesn't open a
// new connection each time (README 15.7).
const g = globalThis as unknown as { __aiOffloadDb?: { db: DB; sqlite: Database.Database } };

function open() {
  const sqlite = new Database(DB_PATH);
  // The web app and the worker write concurrently: WAL + busy timeout (README 15.7).
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: path.join(process.cwd(), "lib", "db", "migrations") });
  return { db, sqlite };
}

export function getDb(): DB {
  if (!g.__aiOffloadDb) g.__aiOffloadDb = open();
  return g.__aiOffloadDb.db;
}

export function getSqlite(): Database.Database {
  getDb();
  return g.__aiOffloadDb!.sqlite;
}

export { schema };
