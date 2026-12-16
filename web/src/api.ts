import { useEffect, useState } from 'react';
import type { day, sectors } from '../../db/read.ts';
import { t } from './i18n.ts';

export type DayData = NonNullable<Awaited<ReturnType<typeof day>>>;
export type SectorsData = NonNullable<Awaited<ReturnType<typeof sectors>>>;

type State<T> = { data?: T; error?: string; loading: boolean };

/** Fetches an API route for `date` (the latest session when null). The last data stays on screen while the next loads. */
export function useApi<T>(route: 'day' | 'sectors', date: string | null): State<T> {
  const [state, setState] = useState<State<T>>({ loading: true });
  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true }));
    fetch(`/api/${route}${date ? `?date=${date}` : ''}`, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ? t(body.error) : t('The data could not be loaded.'));
        setState({ data: body, loading: false });
      })
      .catch((error: Error) => {
        // fetch rejects with a TypeError when the network fails.
        if (error.name !== 'AbortError') setState({ error: error instanceof TypeError ? t('The data could not be loaded.') : error.message, loading: false });
      });
    return () => controller.abort();
  }, [route, date]);
  return state;
}
