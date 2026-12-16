# Closing Bell

[![tests](https://github.com/alissonmpf/closing-bell/actions/workflows/tests.yml/badge.svg)](https://github.com/alissonmpf/closing-bell/actions/workflows/tests.yml)

A dashboard of the Brazilian stock market at the daily close, built from B3's public files.

So far it reads and checks B3's files and keeps every session since 2015 in PostgreSQL. The screens
come next (see [Roadmap](#roadmap)).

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

Node 26 and pnpm. `load` and the database tests need PostgreSQL: copy `.env.example` to `.env` and
fill in the connection strings.

```sh
pnpm install
pnpm probe              # the last trading day, straight from B3
pnpm probe 2026-12-11   # or a given date
pnpm load               # fills the database, then adds the sessions since the last run
pnpm load 2019 2020     # reloads those years
pnpm check              # types, offline tests and database tests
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

## Database

Three tables, in [`db/schema.sql`](db/schema.sql): `quotes` (one row per stock per session, primary
key date and ticker), `sectors` (by ticker root) and `ibovespa` (one close per session). Prices are
`numeric`, so they come back exactly as B3 printed them, and a check constraint refuses a quote whose
low is above its open, close or high.

On an empty database `load` reads one yearly file per year from 2015, inflating and parsing it as a
stream: 1,012,369 quotes from 2015-01-02 to 2026-12-15 took two minutes and 131 MB of disk. A run
after a gap of up to a month reads one daily file per weekday instead; a day without a file (a
holiday, or a session B3 has not published yet) is asked for again next time. A longer gap, or a load
stopped halfway, goes back to the yearly files from the last stored year. Each save replaces the
dates it covers in one transaction, so a run can be repeated at any time.

In production the database is on [Neon](https://neon.com) and the
[`load` workflow](.github/workflows/load.yml) runs `pnpm load` at 22:30 and again at 08:00 São Paulo
time after each weekday session, the second run for the Ibovespa close that B3 publishes later. It
reads the connection string from the `DATABASE_URL` repository secret and can also be started by hand
from the Actions tab.

Five records in B3's files since 2015 contradict themselves: on 2020-06-08 EALT3, RPAD6, SULA3 and
TRPL3 closed below their low, and on 2021-05-18 BGIP4 traded at zero. `load` logs and skips them.
After the load, every session in the database has an Ibovespa close and every Ibovespa close has a
session, and the 2026-12-15 day gives the same 321 stocks and R$ 19,097.4 mi as the B3 file read
directly.

## Tests

The offline suite (`tools/b3.test.ts`) covers each parsing rule with real lines from the 2026-12-15
file, zips written the way B3 writes them, and a fake `fetch` for missing days and server errors.

The database suite (`tools/db.test.ts`) runs against the database in `TEST_DATABASE_URL`, which it
wipes: reloading a day replaces it, a broken quote rolls back the whole save, sectors that leave B3's
list stay. CI runs both suites with a PostgreSQL 19 container.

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
  The database keeps a ticker root's sector after it leaves the list, so from the first load on the
  history stays complete.
- **GitHub pauses scheduled workflows** after 60 days without activity in the repository. When that
  happens the `load` workflow has to be turned on again in the Actions tab; the next run catches up
  on every session it missed.
- **The sector and Ibovespa endpoints are the ones B3's website calls.** They are not documented and
  can change; when they do, the readers fail instead of returning partial data.

## Layout

```
ingest/b3.ts      readers for the quotes, sectors and Ibovespa, each with a pure parser
ingest/load.ts    loads B3's files into the database
ingest/probe.ts   prints the day view from two days of B3 files
db/               schema and writes
tools/            offline, database and live tests
```

## Roadmap

Next come the screens, in React: the day view (sector heatmap sized by traded volume, rises and falls,
rankings) and a sectors page with day, month and year changes.

Market data comes from B3's public files. Nothing here is investment advice.

## License

[MIT](LICENSE)
