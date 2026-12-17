// Reads for the screens. A requested date resolves to the last session on or before it, so a weekend
// or a holiday shows the session before.
import type { Sql } from './store.ts';

export type Stock = { ticker: string; name: string; sector: string | null; close: number; change: number | null; volume: number };
export type SectorChange = { sector: string | null; stocks: number; volume: number; change: number | null };

type Sessions = { date: string; first: string; last: string; previous: string | null; next: string | null; month: string | null; year: string | null };

/** The session for `asked` (the latest when null), the data range, its neighbors and the sessions each change is measured against. */
async function sessions(sql: Sql, asked: string | null): Promise<Sessions | null> {
  const [row] = await sql<Sessions[]>`
    with d as (select max(date) as date from quotes where ${asked}::date is null or date <= ${asked}::date)
    select d.date::text,
      (select min(date)::text from quotes) as first,
      (select max(date)::text from quotes) as last,
      (select max(date)::text from quotes where date < d.date) as previous,
      (select min(date)::text from quotes where date > d.date) as next,
      (select max(date)::text from quotes where date < date_trunc('month', d.date)) as month,
      (select max(date)::text from quotes where date < date_trunc('year', d.date)) as year
    from d where d.date is not null`;
  return row ?? null;
}

/**
 * Every stock traded on `date`, with its change since the close on or before `base` and its volume
 * from the session after `base` through `date`.
 * ponytail: the base close is searched only 40 days back, so a stock idle for longer has no change.
 */
function changes(sql: Sql, date: string, base: string | null) {
  return sql<Stock[]>`
    with base as (
      select distinct on (ticker) ticker, close from quotes
      where date <= ${base}::date and date > ${base}::date - 40
      order by ticker, date desc
    ), traded as (
      select ticker, sum(volume) as volume from quotes
      where date <= ${date}::date and (${base}::date is null or date > ${base}::date)
      group by ticker
    )
    select q.ticker, q.name, s.sector, q.close::float8 as close, t.volume::float8 as volume,
      (q.close / b.close - 1)::float8 as change
    from quotes q
    join traded t using (ticker)
    left join base b using (ticker)
    left join sectors s on s.root = left(q.ticker, 4)
    where q.date = ${date}::date
    order by q.volume desc, q.ticker`;
}

async function ibovespaChange(sql: Sql, date: string, base: string | null) {
  const [row] = await sql<{ close: number; change: number | null }[]>`
    select close::float8, (close / (select close from ibovespa where date = ${base}::date) - 1)::float8 as change
    from ibovespa where date = ${date}::date`;
  return row ?? null;
}

/** Each sector's change: its stocks' changes weighted by the volume they traded over the period. */
export function bySector(stocks: Stock[]): SectorChange[] {
  return [...Map.groupBy(stocks, (s) => s.sector)].map(([sector, list]) => {
    const priced = list.filter((s) => s.change !== null);
    const weight = priced.reduce((sum, s) => sum + s.volume, 0);
    return {
      sector,
      stocks: list.length,
      volume: list.reduce((sum, s) => sum + s.volume, 0),
      change: weight ? priced.reduce((sum, s) => sum + s.change! * s.volume, 0) / weight : null,
    };
  }).sort((a, b) => b.volume - a.volume);
}

export async function day(sql: Sql, asked: string | null) {
  const at = await sessions(sql, asked);
  if (!at) return null;
  const [stocks, ibovespa] = await Promise.all([changes(sql, at.date, at.previous), ibovespaChange(sql, at.date, at.previous)]);
  return { date: at.date, previous: at.previous, next: at.next, first: at.first, last: at.last, ibovespa, stocks: [...stocks], sectors: bySector([...stocks]) };
}

export async function sectors(sql: Sql, asked: string | null) {
  const at = await sessions(sql, asked);
  if (!at) return null;
  const periods = [at.previous, at.month, at.year] as const;
  const [dayStocks, monthStocks, yearStocks] = await Promise.all(periods.map((base) => changes(sql, at.date, base)));
  const ibovespa = await Promise.all(periods.map((base) => ibovespaChange(sql, at.date, base)));
  const month = new Map(bySector([...monthStocks]).map((s) => [s.sector, s.change]));
  const year = new Map(bySector([...yearStocks]).map((s) => [s.sector, s.change]));
  return {
    date: at.date,
    previous: at.previous,
    next: at.next,
    first: at.first,
    last: at.last,
    ibovespa: { close: ibovespa[0]?.close ?? null, day: ibovespa[0]?.change ?? null, month: ibovespa[1]?.change ?? null, year: ibovespa[2]?.change ?? null },
    sectors: bySector([...dayStocks]).map(({ sector, stocks, volume, change }) => ({
      sector, stocks, volume, day: change, month: month.get(sector) ?? null, year: year.get(sector) ?? null,
    })),
  };
}
