// Writes to the database. Each save replaces what it covers, so any load can run again.
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import type { Quote, Sector } from '../ingest/b3.ts';

export type Sql = postgres.Sql;

export const connect = (url = process.env.DATABASE_URL) => {
  if (!url) throw new Error('DATABASE_URL is not set; see .env.example');
  // Neon's connection strings carry channel_binding, a libpq option this driver does not know: it
  // would send it to the server as a setting and the server would refuse the connection.
  const parsed = new URL(url);
  parsed.searchParams.delete('channel_binding');
  // Notices are Postgres saying "already exists, skipping" on every migrate.
  return postgres(parsed.href, { onnotice: () => {} });
};

export const migrate = (sql: Sql) => sql.unsafe(readFileSync(`${import.meta.dirname}/schema.sql`, 'utf8')).simple();

// Postgres takes at most 65,535 parameters per statement: 9 columns times 5,000 rows stays under it.
const BATCH = 5_000;

/** Replaces every quote from `from` to `to` (inclusive) with `quotes`, in one transaction. */
export function saveQuotes(sql: Sql, from: string, to: string, quotes: AsyncIterable<Quote> | Iterable<Quote>) {
  return sql.begin(async (tx) => {
    await tx`delete from quotes where date between ${from} and ${to}`;
    let batch: Quote[] = [];
    let saved = 0;
    const flush = async () => {
      if (batch.length) await tx`insert into quotes ${tx(batch)}`;
      saved += batch.length;
      batch = [];
    };
    for await (const quote of quotes) {
      batch.push(quote);
      if (batch.length === BATCH) await flush();
    }
    await flush();
    return saved;
  });
}

/** Adds or updates sectors by ticker root. Roots missing from `sectors` are kept. */
export async function saveSectors(sql: Sql, sectors: Map<string, Sector>) {
  const rows = [...sectors].map(([root, s]) => ({ root, ...s }));
  if (rows.length) {
    await sql`insert into sectors ${sql(rows)} on conflict (root) do update
      set sector = excluded.sector, subsector = excluded.subsector, segment = excluded.segment`;
  }
}

export async function saveIbovespa(sql: Sql, closes: Map<string, number>) {
  const rows = [...closes].map(([date, close]) => ({ date, close }));
  if (rows.length) await sql`insert into ibovespa ${sql(rows)} on conflict (date) do update set close = excluded.close`;
}
