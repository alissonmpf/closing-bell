// Offline tests for the B3 readers: real COTAHIST lines, hand-made files and a fake fetch.
// Run with `pnpm check`.
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { dailyQuotes, ibovespa, parseCotahist, parseIbovespa, parseLine, parseSectors, sectors, unzip } from '../ingest/b3.ts';

// From COTAHIST_D15122026.
const BEEF3 =
  '012026121502BEEF3       010MINERVA     ON      NM   R$  000000000038700000000004010000000000384000000000039600000000003920000000000392000000000039309571000000000010798600000000004283444200000000000000009999123100000010000000000000BRBEEFACNOR6122';
const IBOV11 =
  '012026121502IBOV11      010IBOVESPA    IBO/         R$  000001631860000000163186000000016318600000001631860000000163186000000000000000000000000000000001000000000000007017000000001145076162000000000000009999123100001000000000000000BRIBOVINDM18023';
const RAIZ55 =
  '012026121502RAIZ55      010RAIZEN      PNA P   N2   R$  000000000162500000000016600000000001440000000000151800000000014400000000001436000000000144003570000000000035390500000000000537322028000000000000009999123100001000000000000000BRRAIZA01PA3101';
const OPTION =
  '012026121578YDUQC195    070YDUQE       ON      NM000R$  000000000000900000000000090000000000009000000000000900000000000090000000000002000000000002500002000000000000002200000000000000019800000000000189602027031900000010000000000000BRYDUQACNOR3107';
const FUND =
  '012026121512CPLG11      010FII CPLG    CI  ERS      R$  000000000107700000000010870000000001062000000000106900000000010790000000001079000000000108000414000000000000025360000000000027132941000000000000009999123100000010000000000000BRCPLGCTF006129';
const ODD_LOT =
  '012026121596CSUD3F      020CSU DIGITAL ON      NM   R$  000000000138700000000013940000000001352000000000136700000000013600000000001360000000000137900298000000000000003391000000000004638172000000000000009999123100000010000000000000BRCSUDACNOR5120';

// Replaces the 1-based field [from, to] of a fixed-width line.
const set = (line: string, from: number, to: number, value: string) =>
  line.slice(0, from - 1) + value.padEnd(to - from + 1) + line.slice(to);

describe('parseLine', () => {
  it('reads every field of a stock record', () => {
    assert.deepEqual(parseLine(BEEF3), {
      date: '2026-12-15',
      ticker: 'BEEF3',
      name: 'MINERVA',
      open: 3.87,
      high: 4.01,
      low: 3.84,
      close: 3.92,
      trades: 9571,
      volume: 42834442,
    });
  });

  it('divides prices by the quote factor', () => {
    assert.equal(parseLine(RAIZ55)?.close, 0.144);
    assert.equal(parseLine(set(BEEF3, 211, 217, '0001000'))?.close, 0.00392);
  });

  it('keeps common, preferred and units, in any standard-lot situation', () => {
    for (const kind of ['ON', 'PN', 'PNA', 'PNB', 'UNT', 'ON  EJ'])
      assert.ok(parseLine(set(BEEF3, 40, 49, kind)), kind);
    for (const bdi of ['02', '05', '06', '07', '08'])
      assert.ok(parseLine(set(BEEF3, 11, 12, bdi)), bdi);
  });

  it('skips the index line, funds, options, odd lots, rights, BDRs and other markets', () => {
    for (const line of [IBOV11, OPTION, FUND, ODD_LOT]) assert.equal(parseLine(line), null);
    for (const [bdi, kind] of [['10', 'DIR'], ['22', 'BNS'], ['34', 'DRN'], ['14', 'CI'], ['96', 'ON']])
      assert.equal(parseLine(set(set(BEEF3, 11, 12, bdi), 40, 49, kind)), null, `${bdi} ${kind}`);
    for (const market of ['020', '030', '070', '080']) assert.equal(parseLine(set(BEEF3, 25, 27, market)), null, market);
  });

  it('skips stocks of the over-the-counter market', () => {
    assert.equal(parseLine(set(BEEF3, 13, 24, 'MRSA6B')), null);
  });

  it('skips header, trailer and blank lines', () => {
    for (const line of ['00COTAHIST.2026BOVESPA 20261215', '99COTAHIST.2026BOVESPA 2026121500000000006', '', '\r'])
      assert.equal(parseLine(line), null);
  });
});

describe('parseCotahist', () => {
  const file = ['00COTAHIST.2026BOVESPA 20261215', BEEF3, IBOV11, RAIZ55, OPTION, FUND, ODD_LOT, '99COTAHIST'];

  it('returns the stocks of a file in order', () => {
    assert.deepEqual(parseCotahist(file.join('\r\n')).map((q) => q.ticker), ['BEEF3', 'RAIZ55']);
  });

  it('reads CRLF and LF files the same way', () => {
    assert.deepEqual(parseCotahist(file.join('\r\n')), parseCotahist(file.join('\n')));
  });

  it('returns nothing for an empty file', () => {
    assert.deepEqual(parseCotahist(''), []);
  });
});

describe('parseIbovespa', () => {
  it('turns the day-by-month grid into dates in order', () => {
    const closes = parseIbovespa(2026, {
      results: [
        { day: 1, rateValue1: null, rateValue4: '187.952,91' },
        { day: 2, rateValue1: '160.538,69', rateValue12: '174.631,18' },
        { day: 31, rateValue1: '1.000,5', rateValue2: null },
      ],
    });
    assert.deepEqual([...closes], [
      ['2026-01-02', 160538.69],
      ['2026-01-31', 1000.5],
      ['2026-04-01', 187952.91],
      ['2026-12-02', 174631.18],
    ]);
  });

  it('returns nothing for a year without results', () => {
    assert.equal(parseIbovespa(2030, { results: [] }).size, 0);
  });
});

// A spreadsheet with the same shape as B3's: group names only on the first row of each group.
const STRINGS = ['SETOR', 'Financeiro', 'Intermediários Financeiros', 'Bancos', 'ITAU', 'ITUB', 'BBDC', 'Água &amp; Saneamento', 'SBSP', 'CÓDIGO', 'Saúde', 'Medicamentos', 'Farmácias', 'RADL'];
const cell = (ref: string, index: number) => `<c r="${ref}" s="1" t="s"><v>${index}</v></c>`;
const SHEET =
  `<sheetData><row r="1">${cell('B1', 0)}</row><row r="2">${cell('F2', 9)}</row>` +
  `<row r="3">${cell('B3', 1)}${cell('C3', 2)}${cell('D3', 3)}${cell('E3', 4)}${cell('F3', 5)}</row>` +
  `<row r="4"><c r="B4" s="1"/>${cell('F4', 6)}</row>` +
  `<row r="5">${cell('D5', 7)}${cell('F5', 8)}</row>` +
  `<row r="6">${cell('B6', 10)}${cell('C6', 11)}${cell('D6', 12)}${cell('F6', 13)}</row>` +
  `<row r="7"><c r="F7" s="1"><v>1234</v></c></row></sheetData>`;
const XLSX = new Map([
  ['xl/sharedStrings.xml', Buffer.from(`<sst>${STRINGS.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join('')}</sst>`)],
  ['xl/worksheets/sheet1.xml', Buffer.from(SHEET)],
]);

describe('parseSectors', () => {
  const banks = { sector: 'Financeiro', subsector: 'Intermediários Financeiros', segment: 'Bancos' };
  const parsed = parseSectors(XLSX);

  it('carries sector, subsector and segment down to the rows below', () => {
    assert.deepEqual(parsed.get('ITUB'), banks);
    assert.deepEqual(parsed.get('BBDC'), banks);
    assert.deepEqual(parsed.get('SBSP'), { ...banks, segment: 'Água & Saneamento' });
    assert.deepEqual(parsed.get('RADL'), { sector: 'Saúde', subsector: 'Medicamentos', segment: 'Farmácias' });
  });

  it('ignores header rows and reads numeric cells as text', () => {
    assert.deepEqual([...parsed.keys()], ['ITUB', 'BBDC', 'SBSP', 'RADL', '1234']);
  });

  it('returns nothing for a sheet without rows', () => {
    assert.equal(parseSectors(new Map()).size, 0);
  });
});

// Writes a zip the way B3 does: sizes left as zero in the local header, then a data descriptor.
function zip(files: Record<string, string>, method = 8): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content, 'latin1');
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(0x0808, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(fileName.length, 26);
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(data.length, 8);
    descriptor.writeUInt32LE(raw.length, 12);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(fileName.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data, descriptor);
    directory.push(central, fileName);
    offset += 30 + fileName.length + data.length + descriptor.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(directory).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}

describe('unzip', () => {
  it('reads deflated entries whose sizes come after the data', () => {
    const files = unzip(zip({ 'a.txt': 'first', 'xl/b.xml': 'x'.repeat(10_000) }));
    assert.deepEqual([...files.keys()], ['a.txt', 'xl/b.xml']);
    assert.equal(files.get('a.txt')?.toString(), 'first');
    assert.equal(files.get('xl/b.xml')?.length, 10_000);
  });

  it('reads stored entries', () => {
    assert.equal(unzip(zip({ 'plain.txt': 'not compressed' }, 0)).get('plain.txt')?.toString(), 'not compressed');
  });
});

describe('fetchers', () => {
  afterEach(() => mock.restoreAll());
  const respond = (body: string | Buffer, status = 200) =>
    mock.method(globalThis, 'fetch', async () => new Response(typeof body === 'string' ? body : new Uint8Array(body), { status }));
  const decode = (url: string) => JSON.parse(atob(url.split('/').at(-1)!));

  it('asks for the daily file of the date and reads its stocks', async () => {
    const fetch = respond(zip({ 'COTAHIST_D15122026.TXT': [BEEF3, FUND, RAIZ55].join('\r\n') }));
    const quotes = await dailyQuotes('2026-12-15');
    assert.equal(fetch.mock.calls[0].arguments[0], 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D15122026.ZIP');
    assert.deepEqual(quotes?.map((q) => q.ticker), ['BEEF3', 'RAIZ55']);
  });

  it('returns null when B3 has no file for the date', async () => {
    respond('<html>not found</html>', 404);
    assert.equal(await dailyQuotes('2026-12-13'), null);
  });

  it('fails on any other error instead of returning partial data', async () => {
    respond('busy', 503);
    await assert.rejects(dailyQuotes('2026-12-15'), /HTTP 503/);
  });

  it('sends the sector and Ibovespa filters as base64 JSON', async () => {
    const fetch = respond(zip(Object.fromEntries([...XLSX].map(([name, data]) => [name, data.toString('latin1')]))));
    assert.equal((await sectors()).get('RADL')?.sector, 'Saúde');
    assert.deepEqual(decode(fetch.mock.calls[0].arguments[0] as string), { language: 'pt-br' });

    mock.restoreAll();
    const ibov = respond(JSON.stringify({ results: [{ day: 2, rateValue1: '160.538,69' }] }));
    assert.deepEqual([...(await ibovespa(2026))], [['2026-01-02', 160538.69]]);
    assert.deepEqual(decode(ibov.mock.calls[0].arguments[0] as string), { index: 'IBOV', language: 'pt-br', year: '2026' });
  });
});
