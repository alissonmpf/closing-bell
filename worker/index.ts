// One Worker serves the built screens and a read-only API over the database. Static files never
// reach this code: wrangler.jsonc sends only /api/* here.
import { day, sectors } from '../db/read.ts';
import { connect, type Sql } from '../db/store.ts';

type Env = { DATABASE_URL: string };
type Context = { waitUntil(promise: Promise<unknown>): void };

const routes: Record<string, (sql: Sql, date: string | null) => Promise<object | null>> = { '/api/day': day, '/api/sectors': sectors };

// The data changes once a day, after the evening load. Ten minutes keeps the database idle for most
// visits and a new session visible soon after it lands.
const CACHE = 'public, max-age=600';

export default {
  async fetch(request: Request, env: Env, ctx: Context) {
    const url = new URL(request.url);
    const route = routes[url.pathname];
    if (!route) return Response.json({ error: 'Not found' }, { status: 404 });
    const date = url.searchParams.get('date');
    if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 });

    // Cloudflare's per-location cache; the type comes from the Workers runtime, not the DOM.
    const cache = (caches as unknown as { default: Cache }).default;
    const hit = await cache.match(request);
    if (hit) return hit;

    const sql = connect(env.DATABASE_URL);
    try {
      const body = await route(sql, date);
      if (!body) return Response.json({ error: 'No session on or before this date' }, { status: 404 });
      const response = Response.json(body, { headers: { 'cache-control': CACHE } });
      ctx.waitUntil(cache.put(request, response.clone()));
      return response;
    } finally {
      ctx.waitUntil(sql.end());
    }
  },
};
