// Prototype: reads two trading days straight from B3 and prints what the day view and the sectors
// page will show, before any database exists. Takes an optional date: `pnpm probe 2026-12-11`.
import { dailyQuotes, ibovespa, sectors, type Quote } from './b3.ts';

// ponytail: fixed liquidity floor so a stock with three trades can't top the rankings; a volume
// percentile if it lets noise through.
const MIN_VOLUME = 1_000_000;

async function lastTwoDays(): Promise<[Quote[], Quote[]]> {
  const days: Quote[][] = [];
  const day = new Date(process.argv[2] ?? Date.now());
  for (let tries = 0; days.length < 2; tries++, day.setUTCDate(day.getUTCDate() - 1)) {
    if (tries > 10) throw new Error('No COTAHIST file in the last 10 days');
    const quotes = await dailyQuotes(day.toISOString().slice(0, 10));
    if (quotes) days.push(quotes);
  }
  return [days[1], days[0]];
}

const [[before, today], bySector] = await Promise.all([lastTwoDays(), sectors()]);
const date = today[0].date;
const previous = new Map(before.map((q) => [q.ticker, q.close]));
const moves = today
  .filter((q) => previous.has(q.ticker))
  .map((q) => ({ ...q, change: q.close / previous.get(q.ticker)! - 1, ...bySector.get(q.ticker.slice(0, 4)) }));

const year = Number(date.slice(0, 4));
const ibov = new Map([...(await ibovespa(year - 1)), ...(await ibovespa(year))]);
const dates = [...ibov.keys()];
const at = dates.indexOf(date);

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const brl = (x: number) => `R$ ${(x / 1e6).toFixed(1)} mi`;
const table = (title: string, rows: object[]) => {
  console.log(title);
  console.table(rows);
};
const row = (q: (typeof moves)[number]) => ({ ticker: q.ticker, name: q.name, close: q.close, change: pct(q.change), volume: brl(q.volume) });
const liquid = moves.filter((q) => q.volume >= MIN_VOLUME).sort((a, b) => b.change - a.change);

console.log(`Close of ${date} (previous session ${before[0].date})`);
console.log(at > 0 ? `Ibovespa ${ibov.get(date)} (${pct(ibov.get(date)! / ibov.get(dates[at - 1])! - 1)})` : `Ibovespa: no close for ${date} yet`);
console.log(
  `${today.length} stocks traded, ${moves.filter((q) => q.change > 0).length} up, ${moves.filter((q) => q.change < 0).length} down,`,
  `${brl(today.reduce((sum, q) => sum + q.volume, 0))} traded`,
);
table('Top gainers', liquid.slice(0, 5).map(row));
table('Top losers', liquid.slice(-5).reverse().map(row));
table('Most traded', [...moves].sort((a, b) => b.volume - a.volume).slice(0, 5).map(row));

// Sector change weighted by traded volume: there is no market cap until the CVM data comes in.
const groups = Map.groupBy(moves, (q) => q.sector ?? '(no sector)');
table(
  'Sectors',
  [...groups]
    .map(([sector, qs]) => {
      const volume = qs.reduce((sum, q) => sum + q.volume, 0);
      return { sector, stocks: qs.length, change: qs.reduce((sum, q) => sum + q.change * q.volume, 0) / volume, volume };
    })
    .sort((a, b) => b.volume - a.volume)
    .map((s) => ({ ...s, change: pct(s.change), volume: brl(s.volume) })),
);
const orphans = moves.filter((q) => !q.sector).map((q) => q.ticker);
if (orphans.length) console.log('No sector:', orphans.join(' '));
