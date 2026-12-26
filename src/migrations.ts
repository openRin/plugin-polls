import type { RinD1Database } from "@openrin/contracts";
import type { PluginMigration } from "@openrin/plugin-kernel/server";

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  question TEXT NOT NULL,
  entry_slug TEXT,
  allow_multiple INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT,
  total_votes INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  poll_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0
)`,
  `CREATE TABLE IF NOT EXISTS poll_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  poll_id INTEGER NOT NULL,
  option_id INTEGER NOT NULL,
  voter_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (poll_id, option_id, voter_hash)
)`,
  `CREATE INDEX IF NOT EXISTS idx_polls_status_created_at ON polls (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_polls_entry_slug ON polls (entry_slug, status)`,
  `CREATE INDEX IF NOT EXISTS idx_poll_options_poll_order ON poll_options (poll_id, sort_order ASC, id ASC)`,
  `CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_voter ON poll_votes (poll_id, voter_hash)`,
] as const;

export const POLLS_OWNED_TABLES = ["polls", "poll_options", "poll_votes"] as const;

export const POLLS_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_polls",
    ownedTables: POLLS_OWNED_TABLES,
    sql: `${INIT_STATEMENTS.join(";\n")};`,
  },
];

const ensuredDbs = new WeakSet<object>();
const inFlightEnsures = new WeakMap<object, Promise<void>>();

async function runEnsure(db: RinD1Database): Promise<void> {
  if (typeof db.batch === "function") {
    await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));
  } else {
    for (const sql of INIT_STATEMENTS) {
      await db.prepare(sql).run();
    }
  }
  ensuredDbs.add(db);
}

export async function ensurePollsTables(db: RinD1Database): Promise<void> {
  if (ensuredDbs.has(db)) return;
  const existing = inFlightEnsures.get(db);
  if (existing) return existing;
  const task = runEnsure(db).finally(() => {
    inFlightEnsures.delete(db);
  });
  inFlightEnsures.set(db, task);
  return task;
}

export function isMissingPollsSchemaError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current !== undefined && current !== null; depth += 1) {
    const msg = current instanceof Error ? current.message : String(current);
    if (/no such (?:table|column)/i.test(msg)) return true;
    if (!(current instanceof Error)) break;
    current = current.cause;
  }
  return false;
}

export async function withPollsSchema<T>(db: RinD1Database, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingPollsSchemaError(err)) throw err;
    await ensurePollsTables(db);
    return fn();
  }
}

export async function withPollsReadFallback<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingPollsSchemaError(err)) throw err;
    return fallback;
  }
}

export default POLLS_MIGRATIONS;
