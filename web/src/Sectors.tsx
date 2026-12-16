import { useState } from 'react';
import type { SectorsData } from './api.ts';
import { count, money, percent, tone } from './format.ts';
import { sectorName, t } from './i18n.ts';

type Period = 'day' | 'month' | 'year';
type Sort = 'volume' | Period;

const PERIODS: [Period, string][] = [['day', t('Day')], ['month', t('Month')], ['year', t('Year')]];

export function Sectors({ data }: { data: SectorsData }) {
  const [sort, setSort] = useState<Sort>('volume');
  const rows = data.sectors.toSorted((a, b) => (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity));
  // Each column's bars share one scale, set by its largest move, the Ibovespa's included.
  const scale = Object.fromEntries(
    PERIODS.map(([p]) => [p, Math.max(...[...data.sectors.map((s) => s[p]), data.ibovespa[p]].map((v) => Math.abs(v ?? 0)), 1e-9)]),
  ) as Record<Period, number>;

  const head = (key: Sort, label: string, className = 'num') => (
    <th key={key} scope="col" className={className} aria-sort={sort === key ? 'descending' : undefined}>
      <button onClick={() => setSort(key)}>
        {label}
        <span aria-hidden="true">{sort === key ? ' ▼' : ''}</span>
      </button>
    </th>
  );

  return (
    <section className="card">
      <header className="card-head">
        <div>
          <h2>{t('Sectors')}</h2>
          <p className="muted">{t('Change on the day, since the end of last month and since the end of last year.')}</p>
        </div>
      </header>
      <div className="table-wrap">
        <table className="sectors">
          <thead>
            <tr>
              <th scope="col">{t('Sector')}</th>
              <th scope="col" className="num wide-only">{t('Stocks')}</th>
              {head('volume', t('Traded on the day'), 'num wide-only')}
              {PERIODS.map(([p, label]) => head(p, label))}
            </tr>
          </thead>
          <tbody>
            <tr className="benchmark">
              <th scope="row">Ibovespa</th>
              <td className="wide-only" />
              <td className="wide-only" />
              {PERIODS.map(([p]) => <ChangeCell key={p} value={data.ibovespa[p]} scale={scale[p]} />)}
            </tr>
            {rows.map((s) => (
              <tr key={s.sector ?? ''}>
                <th scope="row">{sectorName(s.sector)}</th>
                <td className="num wide-only">{count(s.stocks)}</td>
                <td className="num wide-only">{money(s.volume)}</td>
                {PERIODS.map(([p]) => <ChangeCell key={p} value={s[p]} scale={scale[p]} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        {t("A sector's change is the average of its stocks' changes, weighted by what each traded in the period. Prices are not adjusted for dividends, splits or bonus shares.")}
      </p>
    </section>
  );
}

function ChangeCell({ value, scale }: { value: number | null; scale: number }) {
  const width = value === null ? 0 : (Math.abs(value) / scale) * 50;
  return (
    <td className="num change-cell" data-tone={tone(value)}>
      <span className="bar" aria-hidden="true">
        <span style={{ width: `${width}%`, [value !== null && value < 0 ? 'right' : 'left']: '50%' }} />
      </span>
      {percent(value)}
    </td>
  );
}
