import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useApi, type DayData, type SectorsData } from './api.ts';
import { Day } from './Day.tsx';
import { longDate, date as shortDate } from './format.ts';
import { lang, setLang, t } from './i18n.ts';
import { Sectors } from './Sectors.tsx';
import './styles.css';

// Two pages, so plain links and a full load instead of a router.
const page = location.pathname.replace(/\/$/, '') === '/sectors' ? 'sectors' : 'day';

function App() {
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get('date'));
  const { data, error, loading } = useApi<DayData | SectorsData>(page, date);
  const search = date ? `?date=${date}` : '';

  const pick = (value: string | null) => {
    const url = new URL(location.href);
    if (value) url.searchParams.set('date', value);
    else url.searchParams.delete('date');
    history.replaceState(null, '', url);
    setDate(value);
  };

  return (
    <>
      <a className="skip" href="#content">{t('Skip to content')}</a>
      <header className="top">
        <a className="brand" href={`/${search}`} aria-label="Closing Bell">
          <Bell /> <span className="brand-name" translate="no">Closing Bell</span>
        </a>
        <nav aria-label={t('Pages')}>
          <a href={`/${search}`} aria-current={page === 'day' ? 'page' : undefined}>{t('Day')}</a>
          <a href={`/sectors${search}`} aria-current={page === 'sectors' ? 'page' : undefined}>{t('Sectors')}</a>
        </nav>
        <div className="top-tools">
          <div className="segmented" role="group" aria-label={t('Language')}>
            <button aria-pressed={lang === 'pt-BR'} onClick={() => setLang('pt-BR')} lang="pt-BR">PT</button>
            <button aria-pressed={lang === 'en'} onClick={() => setLang('en')} lang="en">EN</button>
          </div>
          <ThemeToggle />
        </div>
      </header>
      <main id="content" tabIndex={-1} aria-busy={loading} className={loading && data ? 'stale' : undefined}>
        {data && (
          <section className="lede">
            <div>
              <h1>{page === 'day' ? t('Close of {date}', { date: longDate(data.date) }) : t('Sectors on {date}', { date: longDate(data.date) })}</h1>
              <p className="muted">{data.previous ? t('Changes against {date}', { date: shortDate(data.previous) }) : t('First session on record')}</p>
            </div>
            <div className="stepper">
              <button className="icon-button" disabled={!data.previous} onClick={() => pick(data.previous)} aria-label={t('Previous session')}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
              </button>
              <input type="date" name="date" autoComplete="off" aria-label={t('Session')} value={data.date} min={data.first} max={data.last}
                onChange={(e) => e.target.value && pick(e.target.value)} />
              <button className="icon-button" disabled={!data.next} onClick={() => pick(data.next)} aria-label={t('Next session')}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
              </button>
              {data.date !== data.last && <button className="ghost" onClick={() => pick(null)}>{t('Latest')}</button>}
            </div>
          </section>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {data ? page === 'day' ? <Day data={data as DayData} /> : <Sectors data={data as SectorsData} /> : !error && <p className="muted">{t('Loading…')}</p>}
      </main>
      <footer>
        <p>{t("Closing quotes from B3's public files, not adjusted for dividends or splits. Not investment advice.")}</p>
        <a href="https://github.com/alissonmpf/closing-bell">{t('Source code')}</a>
      </footer>
    </>
  );
}

function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const flip = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('closing-bell.theme', next);
    setTheme(next);
  };
  return (
    <button className="icon-button" onClick={flip} aria-label={theme === 'dark' ? t('Use the light theme') : t('Use the dark theme')}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {theme === 'dark'
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
      </svg>
    </button>
  );
}

const Bell = () => (
  <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" />
    <path d="M10 21v-6a6 6 0 0 1 12 0v6l1.5 2h-15z M14 25.5a2 2 0 0 0 4 0" />
  </svg>
);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
