// Readers for the public B3 files: daily quotes (COTAHIST), the sector classification and the
// Ibovespa daily closes. Each source has a fetch function and a pure parser, so tools/b3.test.ts can
// test the parsing without the network.
import { createInterface } from 'node:readline';
import { createInflateRaw, inflateRawSync } from 'node:zlib';

const SERHIST = 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist';
const LISTED = 'https://sistemaswebb3-listados.b3.com.br';

export type Quote = {
  date: string;
  ticker: string;
  name: string;
  open: number;
  high: number;
  low: number;
  close: number;
  trades: number;
  volume: number;
};

export type Sector = { sector: string; subsector: string; segment: string };

// Standard lot on the spot market, including companies under sanction, in court-supervised or
// out-of-court restructuring (codes 05 to 08). Odd lots, funds, BDRs, rights and options are left out.
const STOCK_BDI = new Set(['02', '05', '06', '07', '08']);
// Common, preferred and units. The standard lot also carries a line for the Ibovespa itself (IBO/).
const STOCK_KIND = /^(ON|PN|UNT)/;

// Positions are 1-based, as printed in B3's SeriesHistoricas_Layout.pdf.
const field = (line: string, from: number, to: number) => line.slice(from - 1, to).trim();

/** One COTAHIST record, or null for headers, trailers and anything that is not a stock. */
export function parseLine(line: string): Quote | null {
  if (!line.startsWith('01') || field(line, 25, 27) !== '010') return null;
  if (!STOCK_BDI.has(field(line, 11, 12)) || !STOCK_KIND.test(field(line, 40, 49))) return null;
  // A trailing B marks B3's organized over-the-counter market (MRSA3B), not the exchange.
  const ticker = field(line, 13, 24);
  if (ticker.endsWith('B')) return null;
  // Prices have two implied decimals and are quoted per lot of FATCOT shares, usually 1.
  const divisor = 100 * Number(field(line, 211, 217));
  const price = (from: number) => Number(field(line, from, from + 12)) / divisor;
  const date = field(line, 3, 10);
  return {
    date: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`,
    ticker,
    name: field(line, 28, 39),
    open: price(57),
    high: price(70),
    low: price(83),
    close: price(109),
    trades: Number(field(line, 148, 152)),
    volume: Number(field(line, 171, 188)) / 100,
  };
}

export const parseCotahist = (text: string): Quote[] => text.split('\n').flatMap((line) => parseLine(line) ?? []);

/** Stock quotes for one trading day, or null when B3 has no file for it (weekend, holiday, not out yet). */
export async function dailyQuotes(date: string): Promise<Quote[] | null> {
  const res = await fetch(`${SERHIST}/COTAHIST_D${date.split('-').reverse().join('')}.ZIP`);
  if (res.status === 404) return null;
  const [text] = unzip(await body(res)).values();
  return parseCotahist(text.toString('latin1'));
}

/** Stocks of a whole year. The file unpacks to about 1 GB, so it is inflated and parsed as a stream. */
export async function* yearlyQuotes(year: number): AsyncGenerator<Quote> {
  const [{ data }] = entries(await body(await fetch(`${SERHIST}/COTAHIST_A${year}.ZIP`)));
  const text = createInflateRaw().end(data).setEncoding('latin1');
  for await (const line of createInterface({ input: text, crlfDelay: Infinity })) {
    const quote = parseLine(line);
    if (quote) yield quote;
  }
}

/**
 * Sector, subsector and segment of each listed company, keyed by the four-letter ticker root, so
 * PETR covers PETR3 and PETR4. B3 only offers this list as a spreadsheet.
 */
export function parseSectors(xlsx: Map<string, Buffer>): Map<string, Sector> {
  const xml = (name: string) => xlsx.get(name)?.toString('utf8') ?? '';
  const strings = [...xml('xl/sharedStrings.xml').matchAll(/<si>(.*?)<\/si>/gs)].map((m) => xmlText(m[1]));
  const sectors = new Map<string, Sector>();
  // The sheet fills sector, subsector and segment only on the first row of each group.
  const current: Sector = { sector: '', subsector: '', segment: '' };
  // ponytail: regex over the sheet XML, fine for this one generated file; a real xlsx reader if B3 changes the layout.
  for (const [, row] of xml('xl/worksheets/sheet1.xml').matchAll(/<row[^>]*>(.*?)<\/row>/gs)) {
    const cells: Record<string, string> = {};
    for (const [, column, attrs, value] of row.matchAll(/<c r="([A-Z]+)\d+"([^>]*)>(?:<v>([^<]*)<\/v>)?/g)) {
      cells[column] = attrs.includes('t="s"') ? strings[Number(value)] : (value ?? '');
    }
    if (cells.B) current.sector = cells.B;
    if (cells.C) current.subsector = cells.C;
    if (cells.D) current.segment = cells.D;
    if (/^[A-Z0-9]{4}$/.test(cells.F ?? '')) sectors.set(cells.F, { ...current });
  }
  return sectors;
}

export async function sectors(): Promise<Map<string, Sector>> {
  const query = param({ language: 'pt-br' });
  return parseSectors(unzip(await body(await fetch(`${LISTED}/listedCompaniesProxy/CompanyCall/GetDownloadIndustryClassification/${query}`))));
}

type IbovespaYear = { results: ({ day: number } & Record<string, string | number | null>)[] };

/** Ibovespa closing points by date. B3 sends a year as a grid: one row per day, one column per month. */
export function parseIbovespa(year: number, json: IbovespaYear): Map<string, number> {
  const closes: [string, number][] = [];
  for (const row of json.results) {
    for (let month = 1; month <= 12; month++) {
      const value = row[`rateValue${month}`];
      if (value) closes.push([`${year}-${pad(month)}-${pad(row.day)}`, brNumber(String(value))]);
    }
  }
  return new Map(closes.sort(([a], [b]) => a.localeCompare(b)));
}

export async function ibovespa(year: number): Promise<Map<string, number>> {
  const query = param({ index: 'IBOV', language: 'pt-br', year: String(year) });
  const res = await body(await fetch(`${LISTED}/indexStatisticsProxy/IndexCall/GetPortfolioDay/${query}`));
  return parseIbovespa(year, JSON.parse(res.toString('utf8')));
}

/** Files of a zip, by name, unpacked. */
export const unzip = (zip: Buffer) =>
  new Map(entries(zip).map(({ name, deflated, data }) => [name, deflated ? inflateRawSync(data) : data]));

/**
 * Entries of a zip, still compressed. B3 writes each entry's size after its data, so the sizes come
 * from the central directory at the end of the file.
 * ponytail: no zip64 (entries over 4 GB) and the zip itself held in memory, 113 MB for the largest year.
 */
function entries(zip: Buffer) {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  const found: { name: string; deflated: boolean; data: Buffer }[] = [];
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    found.push({
      name: zip.toString('utf8', at + 46, at + 46 + nameLength),
      deflated: zip.readUInt16LE(at + 10) === 8,
      data: zip.subarray(start, start + zip.readUInt32LE(at + 20)),
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return found;
}

async function body(res: Response): Promise<Buffer> {
  if (!res.ok) throw new Error(`${res.url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// B3's listing APIs take their filters as base64 JSON in the path.
const param = (filters: object) => btoa(JSON.stringify(filters));
const pad = (n: number) => String(n).padStart(2, '0');
const brNumber = (value: string) => Number(value.replaceAll('.', '').replace(',', '.'));
const xmlText = (xml: string) =>
  xml.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e as string]!);
