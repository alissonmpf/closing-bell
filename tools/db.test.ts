// Tests for the database layer and the load calendar. The store tests wipe the database in
// TEST_DATABASE_URL and are skipped when it is not set.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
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
