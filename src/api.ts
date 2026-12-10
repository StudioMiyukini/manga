/*
 * @id      ui.client.api
 * @do      appeler_api_serveur
 * @role    orchestration
 * @layer   ui
 * @human   Client HTTP unique : garde le jeton CSRF en mémoire et l'ajoute à
 *          chaque mutation. Aucune donnée sensible en localStorage.
 */
export interface Item {
  id: number; isbn13: string; series_title: string; volume_no: number | null;
  title: string; author: string; illustrator: string; publisher: string; pages: number | null; cover_url: string; summary: string; status: 'owned' | 'wanted';
  release_date: string | null; is_read: boolean; borrower_name?: string | null; lent_at?: string | null;
}
export interface SearchHit {
  isbn13: string; title: string; seriesTitle: string; volumeNo: number | null;
  author: string; date: string; coverUrl: string;
}
export interface Suggestion extends SearchHit { owned: boolean; }
export interface MissingVol { volumeNo: number; isbn13: string; coverUrl: string; title: string; date: string; }
export interface Release { series: string; volumeNo: number; isbn13: string; coverUrl: string; date: string; }
export interface SeriesStatus { series: string; ownedCount: number; total: number; missing: MissingVol[]; }
export interface Stats {
  owned: number; wanted: number; read: number; series: number; loaned: number;
  byPublisher: { publisher: string; count: number }[];
  topSeries: { series: string; count: number }[];
}
export interface Loan {
  id: number; borrower_name: string; lent_at: string; returned_at: string | null;
  item_id: number; title: string; series_title: string; volume_no: number | null; cover_url: string;
}
export interface Meta {
  isbn13: string; title: string; seriesTitle: string; volumeNo: number | null;
  author: string; illustrator: string; publisher: string; date: string; pages: number | null; coverUrl: string; summary: string; source: string;
}

let csrf = '';
export function setCsrf(t: string): void { csrf = t; }

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrf;
  const r = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error) || `erreur ${r.status}`);
  return data as T;
}

export const api = {
  me: () => req<{ email: string; csrf: string }>('GET', '/auth/me'),
  register: (email: string, password: string) => req<{ email: string; csrf: string }>('POST', '/auth/register', { email, password }),
  login: (email: string, password: string) => req<{ email: string; csrf: string }>('POST', '/auth/login', { email, password }),
  logout: () => req<{ ok: true }>('POST', '/auth/logout'),

  listItems: () => req<{ items: Item[] }>('GET', '/api/items/'),
  lookup: (isbn: string) => req<{ meta: Meta }>('GET', `/api/items/lookup/${encodeURIComponent(isbn)}`),
  search: (q: string, lang: 'fr' | 'all' = 'fr') => req<{ results: SearchHit[] }>('GET', `/api/items/search?q=${encodeURIComponent(q)}&lang=${lang}`),
  addItem: (payload: Record<string, unknown>) => req<{ item: Item; meta: Meta }>('POST', '/api/items/', payload),
  updateItem: (id: number, patch: Record<string, unknown>) => req<{ item: Item }>('PATCH', `/api/items/${id}`, patch),
  removeItem: (id: number) => req<{ ok: true }>('DELETE', `/api/items/${id}`),
  suggestions: (id: number) => req<{ suggestions: Suggestion[] }>('GET', `/api/items/${id}/suggestions`),
  seriesStatus: (series: string) => req<SeriesStatus>('GET', `/api/items/series-status?series=${encodeURIComponent(series)}`),
  stats: () => req<Stats>('GET', '/api/stats/'),
  agenda: () => req<{ releases: Release[] }>('GET', '/api/items/agenda'),
  backfill: () => req<{ updated: number; total: number }>('POST', '/api/items/backfill'),
  lend: (id: number, borrower: string) => req<unknown>('POST', `/api/items/${id}/lend`, { borrower }),
  returnItem: (id: number) => req<unknown>('POST', `/api/items/${id}/return`),

  listLoans: () => req<{ loans: Loan[] }>('GET', '/api/loans/'),
};
