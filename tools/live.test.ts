// Tests against the live B3 files. They download about 110 MB and take a minute, so they run apart
// from the offline suite: `pnpm check:live`.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { dailyQuotes, ibovespa, parseLine, sectors, unzip, type Quote, type Sector } from '../ingest/b3.ts';

const SECTORS = [
  'Bens Industriais',
  'Comunicações',
  'Consumo Cíclico',
  'Consumo não Cíclico',
  'Financeiro',
  'Materiais Básicos',
  'Outros',
  'Petróleo, Gás e Biocombustíveis',
  'Saúde',
  'Tecnologia da Informação',
  'Utilidade Pública',
];

function assertQuote(q: Quote, date: string) {
  const at = `${q.ticker} on ${q.date}`;
  assert.equal(q.date, date, at);
  assert.match(q.ticker, /^[A-Z0-9]{4}\d{1,2}$/, at);
  assert.ok(q.low > 0 && q.low <= q.high, `${at}: low ${q.low}, high ${q.high}`);
  for (const price of [q.open, q.close]) assert.ok(q.low <= price && price <= q.high, `${at}: ${price} outside ${q.low}-${q.high}`);
  assert.ok(q.trades > 0 && q.volume > 0, `${at}: ${q.trades} trades, R$ ${q.volume}`);
}

function assertDay(quotes: Quote[], date: string) {
  for (const q of quotes) assertQuote(q, date);
  assert.equal(new Set(quotes.map((q) => q.ticker)).size, quotes.length, `repeated ticker on ${date}`);
  assert.ok(quotes.length >= 250 && quotes.length <= 500, `${quotes.length} stocks on ${date}`);
}

// The yearly files unpack to up to 1 GB, too big for one string, so they are read line by line.
async function yearly(year: number): Promise<Quote[]> {
  const res = await fetch(`https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${year}.ZIP`);
  assert.ok(res.ok, `COTAHIST_A${year}: HTTP ${res.status}`);
  const [text] = unzip(Buffer.from(await res.arrayBuffer())).values();
  const quotes: Quote[] = [];
  for (let start = 0, end = text.indexOf(10); end !== -1; start = end + 1, end = text.indexOf(10, start)) {
    const quote = parseLine(text.toString('latin1', start, end));
    if (quote) quotes.push(quote);
  }
  return quotes;
}

const byDate = (quotes: Quote[]) => Map.groupBy(quotes, (q) => q.date);
const volume = (quotes: Quote[]) => quotes.reduce((sum, q) => sum + q.volume, 0);
const sectorShare = (quotes: Quote[], bySector: Map<string, Sector>) =>
  volume(quotes.filter((q) => bySector.has(q.ticker.slice(0, 4)))) / volume(quotes);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

describe('daily files of the last 20 trading days', () => {
  const days = new Map<string, Quote[]>();
  before(async () => {
    for (const day = new Date(); days.size < 20; day.setUTCDate(day.getUTCDate() - 1)) {
      const quotes = await dailyQuotes(isoDay(day));
      if (quotes) days.set(isoDay(day), quotes);
    }
  });

  it('hold only consistent stock quotes for the date of the file', (t) => {
    for (const [date, quotes] of days) assertDay(quotes, date);
    const counts = [...days.values()].map((q) => q.length);
    t.diagnostic(`${days.size} days from ${[...days.keys()].at(-1)} to ${[...days.keys()][0]}, ${Math.min(...counts)} to ${Math.max(...counts)} stocks a day`);
  });

  it('have a sector for every traded stock', async (t) => {
    const bySector = await sectors();
    const tickers = new Set([...days.values()].flat().map((q) => q.ticker));
    const missing = [...tickers].filter((ticker) => !bySector.has(ticker.slice(0, 4)));
    t.diagnostic(`${tickers.size} tickers, without sector: ${missing.join(' ') || 'none'}`);
    assert.ok(missing.length <= tickers.size * 0.01, `${missing.length} tickers without sector`);
  });

  it('match the Ibovespa calendar', async () => {
    const dates = [...days.keys()];
    const years = [...new Set(dates.map((d) => Number(d.slice(0, 4))))];
    const closes = new Map((await Promise.all(years.map(ibovespa))).flatMap((year) => [...year]));
    // B3 publishes the quote file a few hours before the index statistics, so the newest day may be missing.
    for (const date of dates.slice(1)) assert.ok(closes.has(date), `no Ibovespa close on ${date}`);
  });
});

describe('days without trading', () => {
  it('return null for a Saturday, a Sunday and Christmas', async () => {
    for (const date of ['2026-12-12', '2026-12-13', '2025-12-25']) assert.equal(await dailyQuotes(date), null, date);
  });
});

describe('the 2025 yearly file', () => {
  let year: Map<string, Quote[]>;
  before(async () => {
    year = byDate(await yearly(2025));
  });

  it('holds consistent quotes for every trading day', (t) => {
    for (const [date, quotes] of year) assertDay(quotes, date);
    const rows = [...year.values()].reduce((sum, q) => sum + q.length, 0);
    t.diagnostic(`${year.size} trading days, ${rows} stock quotes`);
  });

  it('has the same trading days as the Ibovespa', async () => {
    assert.deepEqual([...year.keys()].sort(), [...(await ibovespa(2025)).keys()]);
  });

  it('is covered by today\'s sector list', async (t) => {
    // The list only knows today's tickers: ELET3 became AXIA3, BRFS3 and MRFG3 merged into MBRF3,
    // CRFB3 left the exchange. About 8% of the 2025 volume is lost that way; a broken parse loses all of it.
    const share = sectorShare([...year.values()].flat(), await sectors());
    t.diagnostic(`${(share * 100).toFixed(1)}% of the 2025 volume has a sector`);
    assert.ok(share >= 0.9, `${(share * 100).toFixed(1)}%`);
  });

  it('agrees with the daily files of the same dates', async () => {
    for (const date of ['2025-01-02', '2025-06-30', '2025-12-15']) {
      const daily = await dailyQuotes(date);
      const sort = (quotes: Quote[]) => quotes.toSorted((a, b) => a.ticker.localeCompare(b.ticker));
      assert.deepEqual(sort(daily!), sort(year.get(date)!), date);
    }
  });
});

describe('the 2015 yearly file', () => {
  let quotes: Quote[];
  let bySector: Map<string, Sector>;
  before(async () => {
    [quotes, bySector] = await Promise.all([yearly(2015), sectors()]);
  });

  it('holds consistent quotes for every trading day', (t) => {
    const year = byDate(quotes);
    for (const [date, day] of year) {
      for (const q of day) assertQuote(q, date);
      assert.equal(new Set(day.map((q) => q.ticker)).size, day.length, `repeated ticker on ${date}`);
    }
    t.diagnostic(`${year.size} trading days, ${quotes.length} stock quotes`);
    // Companies delisted or renamed since 2015 are not in B3's current list, so old years can only
    // be grouped by sector in part. Measured, not asserted: the first version only goes back a year.
    t.diagnostic(`${(sectorShare(quotes, bySector) * 100).toFixed(1)}% of the 2015 volume has a sector today`);
  });

  it('has the same trading days as the Ibovespa', async () => {
    assert.deepEqual([...byDate(quotes).keys()].sort(), [...(await ibovespa(2015)).keys()]);
  });
});

describe('Ibovespa history', () => {
  it('has a full, plausible series for every year since 2015', async (t) => {
    const lastYear = new Date().getUTCFullYear() - 1;
    let previous: [string, number] | undefined;
    let biggest = { date: '', move: 0 };
    for (let year = 2015; year <= lastYear; year++) {
      const closes = await ibovespa(year);
      assert.ok(closes.size >= 240 && closes.size <= 252, `${closes.size} sessions in ${year}`);
      for (const [date, close] of closes) {
        assert.ok(close > 30_000 && close < 400_000, `${close} on ${date}`);
        if (previous) {
          const days = (Date.parse(date) - Date.parse(previous[0])) / 86_400_000;
          const move = close / previous[1] - 1;
          assert.ok(days > 0 && days <= 6, `${days} days between ${previous[0]} and ${date}`);
          assert.ok(Math.abs(move) < 0.2, `${(move * 100).toFixed(1)}% on ${date}`);
          if (Math.abs(move) > Math.abs(biggest.move)) biggest = { date, move };
        }
        previous = [date, close];
      }
    }
    t.diagnostic(`largest daily move: ${(biggest.move * 100).toFixed(2)}% on ${biggest.date}`);
  });
});
