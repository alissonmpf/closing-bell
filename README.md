# Closing Bell

[![tests](https://github.com/alissonmpf/closing-bell/actions/workflows/tests.yml/badge.svg)](https://github.com/alissonmpf/closing-bell/actions/workflows/tests.yml)

A dashboard of the Brazilian stock market at the daily close, built from B3's public files.

This is the first stage: reading and checking the data. The database and the screens come next (see
[Roadmap](#roadmap)).

## Data

| What | Where it comes from |
|---|---|
| Daily quotes | COTAHIST files, one per trading day and one per year since 1986. Fixed-width text described in B3's `SeriesHistoricas_Layout.pdf`. A day without trading has no file. |
| Sectors | B3's sector classification spreadsheet: sector, subsector and segment for about 350 companies, by four-letter ticker root (PETR covers PETR3 and PETR4). |
| Ibovespa | B3's index statistics, one year of daily closes per request. |

Only stocks of the standard lot on the spot market are kept: common, preferred and units. Odd lots,
funds, BDRs, options, rights, the line the quote file carries for the Ibovespa itself and the
over-the-counter tickers that end in B are left out. That leaves 300 to 350 stocks a day.

## Run it

Node 26, nothing to install.

```sh
pnpm probe              # the last trading day, straight from B3
pnpm probe 2026-12-11   # or a given date
pnpm check              # offline tests, under a second
pnpm check:live         # downloads about 110 MB from B3 and checks 165 thousand quotes
```

`probe` prints what the day view will show: the Ibovespa, how many stocks rose and fell, the top
gainers, losers and most traded, and each sector's change weighted by traded volume.

```
Close of 2026-12-15 (previous session 2026-12-14)
Ibovespa 162465.66 (-0.66%)
321 stocks traded, 122 up, 165 down, R$ 19097.4 mi traded
...
│ 0 │ 'Financeiro'                      │ 46 │ '-1.05%' │ 'R$ 4288.2 mi' │
│ 1 │ 'Petróleo, Gás e Biocombustíveis' │ 12 │ '-1.32%' │ 'R$ 3890.7 mi' │
│ 2 │ 'Utilidade Pública'               │ 42 │ '0.50%'  │ 'R$ 3292.0 mi' │
```

## Tests

The offline suite (`tools/b3.test.ts`) covers each parsing rule with real lines from the 2026-12-15
file, zips written the way B3 writes them, and a fake `fetch` for missing days and server errors.

The live suite (`tools/live.test.ts`) reads the last 20 trading days and the whole of 2015 and 2025.
Every quote must have low ≤ open, close ≤ high, trades and volume above zero and no repeated ticker on
a day. The trading days of each year must match the Ibovespa's, and the daily files must match the
yearly file for the same dates. A separate check with `awk` on the 2026-12-15 file gave the same 321
stocks and the same volume, and five closes from that day match Yahoo Finance.

## Known limits

- **Prices are not adjusted** for splits, bonus shares or dividends. ITUB4 closed 2025-12-15 at 40.36
  in B3's file and at 39.18 on Yahoo, which rescales past prices after later corporate events.
- **The sector list only knows today's tickers.** It covers 92.2% of the volume traded in 2025 and
  72.7% of 2015: ELET3 became AXIA3, BRFS3 and MRFG3 merged into MBRF3, others left the exchange.
  The daily job will store each day's sectors so that history stays complete from then on.
- **The sector and Ibovespa endpoints are the ones B3's website calls.** They are not documented and
  can change; when they do, the readers fail instead of returning partial data.

## Layout

```
ingest/b3.ts      readers for the quotes, sectors and Ibovespa, each with a pure parser
ingest/probe.ts   prints the day view from two days of B3 files
tools/            offline and live tests
```

## Roadmap

1. PostgreSQL schema and a backfill from 2015, reading the yearly files as a stream.
2. A daily job on GitHub Actions that loads the new day and that day's sectors.
3. The screens, in React: the day view (sector heatmap sized by traded volume, rises and falls,
   rankings) and a sectors page with day, month and year changes.

Market data comes from B3's public files. Nothing here is investment advice.

## License

[MIT](LICENSE)
