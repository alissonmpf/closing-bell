import { useState } from 'react';
import type { DayData } from './api.ts';
import { count, date, money, percent, points, price, tone } from './format.ts';
import { sectorName, t } from './i18n.ts';
import { MapLegend, MarketMap } from './MarketMap.tsx';

type Stock = DayData['stocks'][number];

// A stock with a few trades can top the gainers or losers; R$ 1 million a day keeps the lists to
// stocks people actually trade.
const MIN_VOLUME = 1_000_000;
const TOP = 10;

export function Day({ data }: { data: DayData }) {
  const [view, setView] = useState<'map' | 'table'>('map');
  const up = data.stocks.filter((s) => tone(s.change) === 'up').length;
  const down = data.stocks.filter((s) => tone(s.change) === 'down').length;
  const flat = data.stocks.length - up - down;
  const liquid = data.stocks.filter((s) => s.change !== null && s.volume >= MIN_VOLUME);
  const byChange = liquid.toSorted((a, b) => b.change! - a.change!);

  return (
    <>
      <section className="stats" aria-label={t('Summary')}>
        <div className="stat">
          <h2>Ibovespa</h2>
          {data.ibovespa ? (
            <>
              <p className="stat-value">{points(data.ibovespa.close)}</p>
              <Change value={data.ibovespa.change} />
            </>
          ) : (
            <p className="stat-note">{t('B3 publishes the index close a few hours after the quotes.')}</p>
          )}
        </div>
        <div className="stat">
          <h2>{t('Rises and falls')}</h2>
          <p className="stat-value">
            <span data-tone="up">{count(up)}</span> <span className="stat-sep">/</span> <span data-tone="down">{count(down)}</span>
          </p>
          <div className="breadth" aria-hidden="true">
            <span data-tone="up" style={{ flexGrow: up }} />
            <span data-tone="flat" style={{ flexGrow: flat }} />
            <span data-tone="down" style={{ flexGrow: down }} />
          </div>
          <p className="stat-note">{t('{up} up, {down} down, {flat} unchanged', { up: count(up), down: count(down), flat: count(flat) })}</p>
        </div>
        <div className="stat">
          <h2>{t('Traded')}</h2>
          <p className="stat-value">{money(data.stocks.reduce((sum, s) => sum + s.volume, 0))}</p>
          <p className="stat-note">{t('{n} stocks', { n: count(data.stocks.length) })}</p>
        </div>
        <div className="stat">
          <h2>{t('Session')}</h2>
          <p className="stat-value stat-date">{date(data.date)}</p>
          <p className="stat-note">{data.previous ? t('Changes against {date}', { date: date(data.previous) }) : t('First session on record')}</p>
        </div>
      </section>

      <section className="card">
        <header className="card-head">
          <div>
            <h2>{t('Market map')}</h2>
            <p className="muted">{t('Size: traded volume. Color: change on the day.')}</p>
          </div>
          <div className="card-tools">
            {view === 'map' && <MapLegend />}
            <div className="segmented" role="group" aria-label={t('View')}>
              <button aria-pressed={view === 'map'} onClick={() => setView('map')}>{t('Map')}</button>
              <button aria-pressed={view === 'table'} onClick={() => setView('table')}>{t('Table')}</button>
            </div>
          </div>
        </header>
        {view === 'map' ? <MarketMap data={data} /> : <StockTable stocks={data.stocks} />}
      </section>

      <section className="rankings">
        <Ranking title={t('Top gainers')} stocks={byChange.slice(0, TOP)} />
        <Ranking title={t('Top losers')} stocks={byChange.toReversed().slice(0, TOP)} />
        <Ranking title={t('Most traded')} stocks={data.stocks.slice(0, TOP)} showVolume />
      </section>
      <p className="note">{t('Gainers and losers only list stocks with at least R$ 1 million traded on the day.')}</p>
    </>
  );
}

function Change({ value }: { value: number | null }) {
  const sign = tone(value);
  return (
    <p className="stat-change" data-tone={sign}>
      <span aria-hidden="true">{sign === 'up' ? '▲' : sign === 'down' ? '▼' : '■'}</span> {percent(value)}
    </p>
  );
}

function Ranking({ title, stocks, showVolume }: { title: string; stocks: Stock[]; showVolume?: boolean }) {
  return (
    <div className="card ranking">
      <h2>{title}</h2>
      <ol>
        {stocks.map((s) => (
          <li key={s.ticker}>
            <span className="ticker">{s.ticker}</span>
            <span className="name">{s.name}</span>
            <span className="num">{showVolume ? money(s.volume) : price(s.close)}</span>
            <span className="num" data-tone={tone(s.change)}>{percent(s.change)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StockTable({ stocks }: { stocks: Stock[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th scope="col">{t('Ticker')}</th>
            <th scope="col">{t('Company')}</th>
            <th scope="col">{t('Sector')}</th>
            <th scope="col" className="num">{t('Close')}</th>
            <th scope="col" className="num">{t('Change')}</th>
            <th scope="col" className="num">{t('Traded')}</th>
          </tr>
        </thead>
        <tbody>
          {stocks.map((s) => (
            <tr key={s.ticker}>
              <th scope="row" className="ticker">{s.ticker}</th>
              <td>{s.name}</td>
              <td>{sectorName(s.sector)}</td>
              <td className="num">{price(s.close)}</td>
              <td className="num" data-tone={tone(s.change)}>{percent(s.change)}</td>
              <td className="num">{money(s.volume)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
