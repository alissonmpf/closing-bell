// Tests for the database layer and the load calendar. The store tests wipe the database in
// TEST_DATABASE_URL and are skipped when it is not set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { bySector, day, sectors } from '../db/read.ts';
import { connect, migrate, saveIbovespa, saveQuotes, saveSectors, type Sql } from '../db/store.ts';
import type { Quote } from '../ingest/b3.ts';
import { consistentOnly, weekdaysAfter } from '../ingest/load.ts';

describe('weekdaysAfter', () => {
  it('skips the weekend', () => {
    assert.deepEqual(weekdaysAfter('2026-12-11', '2026-12-15'), ['2026-12-14', '2026-12-15']);
  });

  it('is empty when the last session is today or later', () => {
    assert.deepEqual(weekdaysAfter('2026-12-15', '2026-12-15'), []);
    assert.deepEqual(weekdaysAfter('2026-12-16', '2026-12-15'), []);
  });

  it('crosses into a new year', () => {
    assert.deepEqual(weekdaysAfter('2026-12-30', '2027-01-04'), ['2026-12-31', '2027-01-01', '2027-01-04']);
  });
});

const quote = (date: string, ticker: string, close = 10): Quote => ({
  date, ticker, name: ticker, open: close, high: close, low: close, close, trades: 1, volume: 1000,
});

describe('connect', () => {
  it("keeps Neon's SSL setting and drops channel_binding, which the server would refuse", async () => {
    const sql = connect('postgres://user:secret@ep-example.sa-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require');
    assert.equal(sql.options.ssl, 'require');
    assert.equal('channel_binding' in sql.options.connection, false);
    await sql.end();
  });
});

describe('consistentOnly', () => {
  it('leaves out and logs the records B3 printed with contradictory prices', async () => {
    const warn = mock.method(console, 'warn', () => {});
    const ealt3 = { ...quote('2020-06-08', 'EALT3'), open: 20.21, high: 25.1, low: 18.43, close: 18.4 };
    const bgip4 = { ...quote('2021-05-18', 'BGIP4'), open: 0, high: 0, low: 0, close: 0 };
    const kept = await Array.fromAsync(consistentOnly([quote('2020-06-08', 'PETR4'), ealt3, bgip4]));
    warn.mock.restore();
    assert.deepEqual(kept.map((q) => q.ticker), ['PETR4']);
    assert.deepEqual(warn.mock.calls.map((c) => String(c.arguments[0]).split(':')[0]), ['skipped 2020-06-08 EALT3', 'skipped 2021-05-18 BGIP4']);
  });
});

describe('store', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL is not set' }, () => {
  let sql: Sql;
  before(async () => {
    sql = connect(process.env.TEST_DATABASE_URL);
    await sql`drop table if exists quotes, sectors, ibovespa`;
    await migrate(sql);
  });
  after(() => sql?.end());
  beforeEach(() => sql`truncate quotes, sectors, ibovespa`);

  const tickers = async (date: string) =>
    (await sql`select ticker from quotes where date = ${date} order by ticker`).map((r) => r.ticker);

  it('migrates a database that already has the tables', async () => {
    await migrate(sql);
  });

  it('keeps prices exactly as B3 printed them', async () => {
    await saveQuotes(sql, '2026-12-15', '2026-12-15', [{ ...quote('2026-12-15', 'RAIZ4'), open: 0.144, high: 0.15, low: 0.139, close: 0.144, volume: 42834442.37 }]);
    const [row] = await sql`select open, high, low, close, volume from quotes`;
    assert.deepEqual({ ...row }, { open: '0.144', high: '0.15', low: '0.139', close: '0.144', volume: '42834442.37' });
  });

  it('replaces the quotes of its range and leaves other days alone', async () => {
    await saveQuotes(sql, '2026-12-14', '2026-12-15', [quote('2026-12-14', 'PETR4'), quote('2026-12-15', 'PETR4'), quote('2026-12-15', 'VALE3')]);
    const saved = await saveQuotes(sql, '2026-12-15', '2026-12-15', [quote('2026-12-15', 'VALE3', 11)]);
    assert.equal(saved, 1);
    assert.deepEqual(await tickers('2026-12-14'), ['PETR4']);
    assert.deepEqual(await tickers('2026-12-15'), ['VALE3']);
    assert.equal((await sql`select close from quotes where ticker = 'VALE3'`)[0].close, '11');
  });

  it('writes a stream longer than one batch', async () => {
    async function* many() {
      for (let i = 0; i < 12_345; i++) yield quote('2026-12-15', `T${i}`);
    }
    assert.equal(await saveQuotes(sql, '2026-12-15', '2026-12-15', many()), 12_345);
    assert.equal((await sql`select count(*)::int as n from quotes`)[0].n, 12_345);
  });

  it('rejects a quote whose prices contradict each other and keeps what was there', async () => {
    await saveQuotes(sql, '2026-12-15', '2026-12-15', [quote('2026-12-15', 'PETR4')]);
    const broken = { ...quote('2026-12-15', 'VALE3'), low: 12, high: 11 };
    await assert.rejects(saveQuotes(sql, '2026-12-15', '2026-12-15', [broken]), /quotes_check/);
    assert.deepEqual(await tickers('2026-12-15'), ['PETR4']);
  });

  it('rejects the same ticker twice on one day', async () => {
    await assert.rejects(saveQuotes(sql, '2026-12-15', '2026-12-15', [quote('2026-12-15', 'PETR4'), quote('2026-12-15', 'PETR4')]), /quotes_pkey/);
  });

  it('updates sectors and keeps roots that left the list', async () => {
    const health = { sector: 'Saúde', subsector: 'Comércio e Distribuição', segment: 'Medicamentos e Outros Produtos' };
    const oil = { sector: 'Petróleo, Gás e Biocombustíveis', subsector: 'Petróleo, Gás e Biocombustíveis', segment: 'Exploração, Refino e Distribuição' };
    await saveSectors(sql, new Map([['RADL', health], ['ELET', oil]]));
    await saveSectors(sql, new Map([['RADL', { ...health, segment: 'Drogarias' }]]));
    const rows = await sql`select root, segment from sectors order by root`;
    assert.deepEqual(rows.map((r) => [r.root, r.segment]), [['ELET', oil.segment], ['RADL', 'Drogarias']]);
  });

  it('overwrites an Ibovespa close for the same day', async () => {
    await saveIbovespa(sql, new Map([['2026-12-14', 163_545.12], ['2026-12-15', 160_000]]));
    await saveIbovespa(sql, new Map([['2026-12-15', 162_465.66]]));
    const rows = await sql`select date::text, close from ibovespa order by date`;
    assert.deepEqual(rows.map((r) => [r.date, r.close]), [['2026-12-14', '163545.12'], ['2026-12-15', '162465.66']]);
  });

  it('does nothing with empty input', async () => {
    await saveSectors(sql, new Map());
    await saveIbovespa(sql, new Map());
    assert.equal(await saveQuotes(sql, '2026-12-15', '2026-12-15', []), 0);
  });
});

describe('bySector', () => {
  it('weights changes by volume and leaves stocks without a change out of the weights', () => {
    const stock = (sector: string | null, change: number | null, volume: number) => ({ ticker: 'X', name: 'X', sector, close: 1, change, volume });
    assert.deepEqual(bySector([stock('Saúde', 0.1, 1000), stock('Saúde', -0.1, 3000), stock('Saúde', null, 500), stock(null, null, 9000)]), [
      { sector: null, stocks: 1, volume: 9000, change: null },
      { sector: 'Saúde', stocks: 3, volume: 4500, change: -0.05 },
    ]);
  });
});

describe('reads', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL is not set' }, () => {
  let sql: Sql;
  const close = (date: string, ticker: string, price: number, volume = 1000) => ({ ...quote(date, ticker, price), volume });
  before(async () => {
    sql = connect(process.env.TEST_DATABASE_URL);
    await migrate(sql);
    await sql`truncate quotes, sectors, ibovespa`;
    await saveQuotes(sql, '2025-01-01', '2026-12-31', [
      close('2025-12-30', 'PETR4', 30), close('2025-12-30', 'VALE3', 50),
      close('2026-11-30', 'PETR4', 35), close('2026-11-30', 'VALE3', 60),
      close('2026-12-11', 'VALE3', 55),
      close('2026-12-14', 'PETR4', 38),
      close('2026-12-15', 'PETR4', 39, 3000), close('2026-12-15', 'VALE3', 66, 2000), close('2026-12-15', 'NEWW3', 10, 500),
    ]);
    await saveSectors(sql, new Map([
      ['PETR', { sector: 'Petróleo, Gás e Biocombustíveis', subsector: '', segment: '' }],
      ['VALE', { sector: 'Materiais Básicos', subsector: '', segment: '' }],
    ]));
    await saveIbovespa(sql, new Map([['2025-12-30', 80_000], ['2026-11-30', 90_000], ['2026-12-14', 100_000], ['2026-12-15', 101_000]]));
  });
  after(() => sql?.end());

  it('shows the last session on or before the asked date, with changes since each stock last traded', async () => {
    const d = await day(sql, '2026-12-16');
    assert.deepEqual([d?.date, d?.previous, d?.next, d?.first, d?.last], ['2026-12-15', '2026-12-14', null, '2025-12-30', '2026-12-15']);
    const before = await day(sql, '2026-12-14');
    assert.deepEqual([before?.previous, before?.next], ['2026-12-11', '2026-12-15']);
    assert.deepEqual(d?.stocks.map((s) => [s.ticker, s.sector, s.volume, s.change?.toFixed(4) ?? null]), [
      ['PETR4', 'Petróleo, Gás e Biocombustíveis', 3000, (39 / 38 - 1).toFixed(4)],
      ['VALE3', 'Materiais Básicos', 2000, '0.2000'], // since 2026-12-11: no trade on the previous session
      ['NEWW3', null, 500, null],
    ]);
    assert.equal(d?.ibovespa?.change?.toFixed(4), '0.0100');
    assert.deepEqual(d?.sectors.map((s) => s.sector), ['Petróleo, Gás e Biocombustíveis', 'Materiais Básicos', null]);
  });

  it('measures month and year against the last session before each began', async () => {
    const s = await sectors(sql, null);
    const round = (n: number | null) => n?.toFixed(4) ?? null;
    assert.deepEqual(s?.sectors.map((x) => [x.sector, round(x.day), round(x.month), round(x.year)]), [
      ['Petróleo, Gás e Biocombustíveis', round(39 / 38 - 1), round(39 / 35 - 1), '0.3000'],
      ['Materiais Básicos', '0.2000', '0.1000', '0.3200'],
      [null, null, null, null],
    ]);
    assert.deepEqual([s?.ibovespa.day, s?.ibovespa.month, s?.ibovespa.year].map(round), ['0.0100', round(101 / 90 - 1), round(101 / 80 - 1)]);
  });

  it('has nothing before the first session', async () => {
    assert.equal(await day(sql, '2025-12-29'), null);
    assert.equal(await sectors(sql, '2025-12-29'), null);
  });
});
