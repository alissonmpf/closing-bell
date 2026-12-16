// Brings the database up to date from B3's files. `pnpm load 2019 2020` reloads those years instead.
import { connect, migrate, saveIbovespa, saveQuotes, saveSectors, type Sql } from '../db/store.ts';
import { dailyQuotes, ibovespa, sectors, yearlyQuotes, type Quote } from './b3.ts';

const FIRST_YEAR = 2015;
const DAY = 86_400_000;

/** Weekdays after `last`, up to and including `today`, both YYYY-MM-DD. */
export function weekdaysAfter(last: string, today: string): string[] {
  const days: string[] = [];
  for (let time = Date.parse(last) + DAY; time <= Date.parse(today); time += DAY) {
    const day = new Date(time);
    if (day.getUTCDay() % 6) days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

// B3's own files hold a few records whose prices contradict each other: four stocks closed below their
// low on 2020-06-08 and BGIP4 traded at zero on 2021-05-18. The table refuses them, so they are logged
// and left out rather than failing the whole day.
const consistent = (q: Quote) => 0 < q.low && q.low <= Math.min(q.open, q.close) && Math.max(q.open, q.close) <= q.high;

export async function* consistentOnly(quotes: AsyncIterable<Quote> | Iterable<Quote>) {
  for await (const q of quotes) {
    if (consistent(q)) yield q;
    else console.warn(`skipped ${q.date} ${q.ticker}: open ${q.open}, high ${q.high}, low ${q.low}, close ${q.close}`);
  }
}

async function loadYear(sql: Sql, year: number) {
  const started = performance.now();
  const saved = await saveQuotes(sql, `${year}-01-01`, `${year}-12-31`, consistentOnly(yearlyQuotes(year)));
  await saveIbovespa(sql, await ibovespa(year));
  console.log(`${year}: ${saved} quotes in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

async function loadDays(sql: Sql, today: string) {
  const [{ last }] = await sql`select max(date)::text as last from quotes`;
  for (const date of weekdaysAfter(last, today)) {
    // A holiday, or a session B3 has not published yet: the next run asks again.
    const quotes = await dailyQuotes(date);
    console.log(`${date}: ${quotes ? `${quotes.length} quotes` : 'no file'}`);
    if (quotes) await saveQuotes(sql, date, date, consistentOnly(quotes));
  }
  // The index statistics come out hours after the quotes, so the newest session gets its Ibovespa
  // close on the next run. That run can fall in January, hence last year too.
  const year = Number(today.slice(0, 4));
  for (const y of [year - 1, year]) await saveIbovespa(sql, await ibovespa(y));
}

if (import.meta.main) {
  const years = process.argv.slice(2).map(Number);
  if (!years.every((y) => Number.isInteger(y) && y >= FIRST_YEAR)) throw new Error(`Usage: pnpm load [year ...], years from ${FIRST_YEAR}`);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  const sql = connect();
  try {
    await migrate(sql);
    await saveSectors(sql, await sectors());
    if (years.length) {
      for (const year of years) await loadYear(sql, year);
    } else {
      // A new database, or a load stopped halfway, takes the yearly files from the last stored year;
      // a gap of a few weeks takes one daily file per weekday.
      const [{ last }] = await sql`select max(date)::text as last from quotes`;
      if (!last || Date.parse(today) - Date.parse(last) > 31 * DAY) {
        for (let year = last ? Number(last.slice(0, 4)) : FIRST_YEAR; year <= Number(today.slice(0, 4)); year++) await loadYear(sql, year);
      }
      await loadDays(sql, today);
    }
  } finally {
    await sql.end();
  }
}
