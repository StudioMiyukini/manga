/*
 * @id      ui.client.collection
 * @do      ecran_collection
 * @role    ui
 * @layer   ui
 * @human   La collection du user : couvertures groupées par série, statut,
 *          badge prêt/lu, complétion de série (tomes manquants), filtres.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, type Item, type SeriesStatus, type MissingVol, type Release } from '../api.ts';
import { ItemDetail } from './ItemDetail.tsx';

type Filter = 'all' | 'owned' | 'wanted' | 'toread';

// Bandeau d'accueil : les dernières sorties des séries suivies (possédées) que
// l'utilisateur n'a pas encore. Chargé en arrière-plan pour ne pas retarder la
// collection.
function HomeReleases({ onAdded }: { onAdded: () => void }) {
  const [rel, setRel] = useState<Release[] | null>(null);
  const [adding, setAdding] = useState('');

  useEffect(() => {
    let alive = true;
    api.agenda().then(r => { if (alive) setRel(r.releases.slice(0, 12)); }).catch(() => { if (alive) setRel([]); });
    return () => { alive = false; };
  }, []);

  async function add(r: Release) {
    setAdding(r.isbn13);
    try { await api.addItem({ isbn: r.isbn13, status: 'owned' }); setRel(prev => prev ? prev.filter(x => x.isbn13 !== r.isbn13) : prev); onAdded(); }
    catch { /* ignore */ } finally { setAdding(''); }
  }

  if (!rel || rel.length === 0) return null;

  return (
    <section className="mb-6">
      <h2 className="font-display font-bold text-washi/80 mb-2">Sorties récentes de tes séries</h2>
      <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
        {rel.map(r => (
          <div key={r.isbn13} className="w-24 shrink-0">
            <div className="aspect-[2/3] rounded-lg bg-sumi overflow-hidden">
              {r.coverUrl
                ? <img src={r.coverUrl} alt="" className="w-full h-full object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                : <div className="w-full h-full grid place-items-center text-washi/30 text-xs">?</div>}
            </div>
            <p className="text-[11px] text-washi/60 mt-1 truncate">{r.series}</p>
            <p className="text-[11px] text-washi/40">T.{r.volumeNo} · {r.date}</p>
            <button disabled={adding === r.isbn13} onClick={() => add(r)}
              className="w-full mt-0.5 bg-vermilion hover:bg-vermilion-600 disabled:opacity-50 rounded text-[11px] py-0.5">
              {adding === r.isbn13 ? '…' : '+ Ajouter'}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

// Ligne de complétion d'une série : « X / Y » et, sur demande, les tomes
// manquants à ajouter (croise le catalogue BnF avec la collection).
function SeriesCompletion({ series, onChanged }: { series: string; onChanged: () => void }) {
  const [st, setSt] = useState<SeriesStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState('');

  async function toggle() {
    setOpen(o => !o);
    if (!st) { setBusy(true); try { setSt(await api.seriesStatus(series)); } catch { /* ignore */ } finally { setBusy(false); } }
  }
  async function add(m: MissingVol) {
    setAdding(m.isbn13);
    try { await api.addItem({ isbn: m.isbn13, status: 'owned' }); setSt(s => s ? { ...s, missing: s.missing.filter(x => x.isbn13 !== m.isbn13), ownedCount: s.ownedCount + 1 } : s); onChanged(); }
    catch { /* ignore */ } finally { setAdding(''); }
  }

  return (
    <div className="mb-2">
      <button onClick={toggle} className="text-xs text-washi/40 hover:text-washi/70">
        {busy ? 'catalogue…' : st ? `${st.ownedCount} / ${st.total} · ${st.missing.length} manquant${st.missing.length > 1 ? 's' : ''}` : 'compléter la série ▾'}
      </button>
      {open && st && st.missing.length > 0 && (
        <div className="flex gap-2 overflow-x-auto py-2 -mx-1 px-1">
          {st.missing.map(m => (
            <div key={m.isbn13} className="w-16 shrink-0">
              <div className="aspect-[2/3] rounded bg-ink overflow-hidden">
                {m.coverUrl
                  ? <img src={m.coverUrl} alt="" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  : <div className="w-full h-full grid place-items-center text-washi/30 text-xs">?</div>}
              </div>
              <button disabled={adding === m.isbn13} onClick={() => add(m)}
                className="w-full mt-0.5 bg-vermilion hover:bg-vermilion-600 disabled:opacity-50 rounded text-[10px] py-0.5">
                {adding === m.isbn13 ? '…' : `+ T.${m.volumeNo}`}
              </button>
            </div>
          ))}
        </div>
      )}
      {open && st && st.missing.length === 0 && <p className="text-xs text-vermilion/80 py-1">Série complète 🎉</p>}
    </div>
  );
}

export function Collection() {
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    try { setItems((await api.listItems()).items); } finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, []);

  const groups = useMemo(() => {
    const kept = items.filter(i =>
      (filter === 'all' || (filter === 'toread' ? i.status === 'owned' && !i.is_read : i.status === filter)) &&
      (q === '' || (i.series_title + ' ' + i.title + ' ' + (i.author || '')).toLowerCase().includes(q.toLowerCase())));
    // Clé normalisée : « Tanya the Evil » et « Tanya, the evil » se regroupent.
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const by = new Map<string, { label: string; labels: Map<string, number>; items: Item[] }>();
    for (const i of kept) {
      const raw = i.series_title || i.title || 'Sans titre';
      const k = norm(raw) || 'sans-titre';
      let g = by.get(k);
      if (!g) { g = { label: raw, labels: new Map(), items: [] }; by.set(k, g); }
      g.items.push(i);
      g.labels.set(raw, (g.labels.get(raw) ?? 0) + 1);
    }
    // Étiquette affichée : la variante la plus fréquente (à égalité, la plus longue).
    for (const g of by.values()) {
      g.label = [...g.labels.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
      g.items.sort((a, b) => (a.volume_no ?? 1e9) - (b.volume_no ?? 1e9));
    }
    return [...by.values()].map(g => [g.label, g.items] as [string, Item[]])
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [items, filter, q]);

  const FILTERS: Array<[Filter, string]> = [['all', 'Tout'], ['owned', 'Possédés'], ['wanted', 'Souhaités'], ['toread', 'À lire']];

  return (
    <div className="p-4 max-w-3xl mx-auto pb-24">
      {!loading && items.length > 0 && <HomeReleases onAdded={reload} />}
      <div className="flex gap-2 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher (série, titre, auteur)…"
          className="flex-1 bg-sumi border border-washi/10 rounded-lg px-3 py-2 text-sm outline-none focus:border-vermilion" />
      </div>
      <div className="flex gap-1 mb-5 text-sm">
        {FILTERS.map(([f, label]) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full ${filter === f ? 'bg-vermilion text-white' : 'bg-sumi text-washi/60'}`}>
            {label}
          </button>
        ))}
      </div>

      {loading ? <p className="text-washi/40">Chargement…</p>
        : groups.length === 0 ? (
          <div className="text-center text-washi/40 mt-20">
            <p className="text-5xl mb-3">棚</p>
            <p>Aucun tome. Scanne un ISBN pour commencer.</p>
          </div>
        ) : groups.map(([series, vols]) => (
          <section key={series} className="mb-7">
            <h2 className="font-display font-bold text-washi/80 mb-1">{series}
              <span className="text-washi/30 text-sm font-body font-normal"> · {vols.length}</span></h2>
            {series !== 'Sans titre' && <SeriesCompletion series={series} onChanged={reload} />}
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {vols.map(i => (
                <button key={i.id} onClick={() => setOpen(i)} className="text-left group">
                  <div className="aspect-[2/3] rounded-lg overflow-hidden bg-sumi relative">
                    {i.cover_url
                      ? <img src={i.cover_url} alt={i.title} className="w-full h-full object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                      : <div className="w-full h-full grid place-items-center text-washi/30 text-2xl">?</div>}
                    {i.status === 'wanted' && <span className="absolute top-1 left-1 bg-black/70 text-[10px] px-1.5 py-0.5 rounded">souhaité</span>}
                    {i.is_read && i.status === 'owned' && <span className="absolute top-1 right-1 bg-vermilion/90 text-[10px] px-1.5 py-0.5 rounded">lu</span>}
                    {i.borrower_name && <span className="absolute bottom-1 left-1 right-1 bg-vermilion/90 text-[10px] px-1 py-0.5 rounded text-center truncate">prêté · {i.borrower_name}</span>}
                  </div>
                  <p className="text-xs text-washi/60 mt-1 truncate">{i.volume_no != null ? `T.${i.volume_no}` : i.title}</p>
                </button>
              ))}
            </div>
          </section>
        ))}

      {open && <ItemDetail item={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </div>
  );
}
