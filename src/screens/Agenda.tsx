/*
 * @id      ui.client.agenda
 * @do      ecran_agenda_sorties
 * @role    ui
 * @layer   ui
 * @human   Agenda des sorties par collection : pour les séries que tu suis, les
 *          tomes parus que tu n'as pas encore, groupés par série et datés. Un
 *          bouton ajoute directement le tome.
 */
import { useEffect, useState } from 'react';
import { api, type Release } from '../api.ts';

export function Agenda() {
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [adding, setAdding] = useState('');

  async function load() {
    try { setReleases((await api.agenda()).releases); } catch { setReleases([]); }
  }
  useEffect(() => { load(); }, []);

  async function add(r: Release) {
    setAdding(r.isbn13);
    try { await api.addItem({ isbn: r.isbn13, status: 'owned' }); setReleases(prev => prev ? prev.filter(x => x.isbn13 !== r.isbn13) : prev); }
    catch { /* ignore */ } finally { setAdding(''); }
  }

  if (releases === null) return <div className="p-4 text-washi/40">Analyse de tes séries…</div>;

  // Regroupe par série, en gardant l'ordre chronologique (récent d'abord).
  const bySeries = new Map<string, Release[]>();
  for (const r of releases) (bySeries.get(r.series) ?? bySeries.set(r.series, []).get(r.series)!).push(r);

  return (
    <div className="p-4 max-w-2xl mx-auto pb-24">
      <h1 className="font-display font-bold text-xl mb-1">Sorties</h1>
      <p className="text-washi/40 text-xs mb-4">Tomes parus de tes séries que tu n'as pas encore, du plus récent au plus ancien.</p>

      {releases.length === 0 ? (
        <p className="text-washi/40 mt-10 text-center">Rien à signaler : tes séries sont à jour, ou le catalogue n'a pas de tome daté plus récent.</p>
      ) : [...bySeries.entries()].map(([series, rows]) => (
        <section key={series} className="mb-6">
          <h2 className="font-display font-bold text-washi/80 mb-2">{series}</h2>
          <div className="flex flex-col gap-2">
            {rows.map(r => (
              <div key={r.isbn13} className="flex items-center gap-3 bg-sumi rounded-lg p-2">
                {r.coverUrl
                  ? <img src={r.coverUrl} alt="" className="w-10 rounded object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  : <div className="w-10 aspect-[2/3] rounded bg-ink grid place-items-center text-washi/30 text-xs">?</div>}
                <div className="flex-1 text-sm">
                  <p className="font-medium">Tome {r.volumeNo}</p>
                  <p className="text-washi/40 text-xs">{r.date}</p>
                </div>
                <button disabled={adding === r.isbn13} onClick={() => add(r)}
                  className="bg-vermilion hover:bg-vermilion-600 disabled:opacity-50 rounded-lg px-3 py-1.5 text-sm">
                  {adding === r.isbn13 ? '…' : '+ Ajouter'}
                </button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
