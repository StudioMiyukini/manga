/*
 * @id      ui.client.itemDetail
 * @do      ecran_fiche_tome
 * @role    ui
 * @layer   ui
 * @human   Fiche d'un tome : couverture, résumé, code-barres à montrer au libraire,
 *          bascule possédé/souhaité, prêt/retour, suppression.
 */
import { useEffect, useState } from 'react';
import { api, type Item, type Suggestion } from '../api.ts';
import { Barcode } from '../components/Barcode.tsx';

export function ItemDetail({ item, onClose, onChanged }: { item: Item; onClose: () => void; onChanged: () => void }) {
  const [showCode, setShowCode] = useState(false);
  const [borrower, setBorrower] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [adding, setAdding] = useState('');
  const [changed, setChanged] = useState(false);
  // Fermer : si on a ajouté des tomes suggérés, on recharge la collection.
  const close = () => (changed ? onChanged() : onClose());

  useEffect(() => {
    let alive = true;
    api.suggestions(item.id).then(r => { if (alive) setSuggestions(r.suggestions); }).catch(() => { if (alive) setSuggestions([]); });
    return () => { alive = false; };
  }, [item.id]);

  async function addSuggestion(s: Suggestion) {
    setAdding(s.isbn13); setError('');
    try {
      await api.addItem({ isbn: s.isbn13, status: 'owned' });
      setSuggestions(prev => prev ? prev.map(x => x.isbn13 === s.isbn13 ? { ...x, owned: true } : x) : prev);
      setChanged(true);
    } catch (e) { setError((e as Error).message); } finally { setAdding(''); }
  }

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/70 z-40 grid place-items-end sm:place-items-center" onClick={close}>
      <div className="bg-sumi w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl p-5 max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex justify-between items-start mb-3">
          <div>
            <p className="font-display font-bold text-lg">{item.series_title || item.title}</p>
            {item.volume_no != null && <p className="text-washi/50">Tome {item.volume_no}</p>}
          </div>
          <button onClick={close} className="text-washi/50 text-xl px-2" aria-label="Fermer">✕</button>
        </div>

        {showCode ? (
          <div className="text-center py-4">
            <Barcode isbn13={item.isbn13} />
            <button onClick={() => setShowCode(false)} className="text-washi/50 text-sm mt-4">← Retour</button>
          </div>
        ) : (
          <>
            <div className="flex gap-4">
              {item.cover_url
                ? <img src={item.cover_url} alt={item.title} className="w-28 rounded-lg object-cover" onError={(e)=>{ e.currentTarget.style.display="none"; }} />
                : <div className="w-28 aspect-[2/3] rounded-lg bg-ink grid place-items-center text-washi/30">?</div>}
              <div className="text-sm text-washi/70 flex-1">
                {item.author && <p className="text-washi/80">{item.author}</p>}
                <dl className="text-xs text-washi/50 mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                  {item.illustrator && <><dt>Dessin</dt><dd className="text-washi/70">{item.illustrator}</dd></>}
                  {item.publisher && <><dt>Éditeur</dt><dd className="text-washi/70">{item.publisher}</dd></>}
                  {item.release_date && <><dt>Parution</dt><dd className="text-washi/70">{item.release_date}</dd></>}
                  {item.pages != null && <><dt>Pages</dt><dd className="text-washi/70">{item.pages}</dd></>}
                  <dt>ISBN</dt><dd className="font-mono text-washi/70">{item.isbn13}</dd>
                </dl>
              </div>
            </div>

            {item.summary && <p className="text-sm text-washi/60 mt-3 whitespace-pre-line">{item.summary}</p>}

            {error && <p className="text-vermilion text-sm mt-3">{error}</p>}

            <button onClick={() => setShowCode(true)}
              className="w-full mt-4 bg-white text-ink rounded-lg py-2.5 font-semibold">Afficher le code-barres 📊</button>

            <button disabled={busy} onClick={() => act(() => api.updateItem(item.id, { isRead: !item.is_read }))}
              className={`w-full mt-3 rounded-lg py-2 text-sm border ${item.is_read ? 'bg-vermilion/15 border-vermilion/40 text-vermilion' : 'bg-ink border-washi/15 text-washi/70'}`}>
              {item.is_read ? '✓ Lu' : 'Marquer comme lu'}
            </button>

            <div className="grid grid-cols-2 gap-2 mt-2">
              <button disabled={busy} onClick={() => act(() => api.updateItem(item.id, { status: item.status === 'owned' ? 'wanted' : 'owned' }))}
                className="bg-ink border border-washi/15 rounded-lg py-2 text-sm">
                {item.status === 'owned' ? 'Marquer souhaité' : 'Marquer possédé'}
              </button>
              <button disabled={busy} onClick={() => { if (confirm('Retirer ce tome ?')) act(() => api.removeItem(item.id)); }}
                className="bg-ink border border-vermilion/40 text-vermilion rounded-lg py-2 text-sm">Retirer</button>
            </div>

            <div className="mt-4 border-t border-washi/10 pt-4">
              {item.borrower_name ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-washi/70">Prêté à <b>{item.borrower_name}</b></p>
                  <button disabled={busy} onClick={() => act(() => api.returnItem(item.id))}
                    className="bg-vermilion rounded-lg px-3 py-1.5 text-sm">Rendu</button>
                </div>
              ) : (
                <form onSubmit={e => { e.preventDefault(); if (borrower.trim()) act(() => api.lend(item.id, borrower.trim())); }}
                  className="flex gap-2">
                  <input value={borrower} onChange={e => setBorrower(e.target.value)} placeholder="Prêter à…"
                    className="flex-1 bg-ink border border-washi/15 rounded-lg px-3 py-2 text-sm outline-none focus:border-vermilion" />
                  <button disabled={busy || !borrower.trim()} className="bg-ink border border-washi/15 rounded-lg px-3 text-sm disabled:opacity-40">Prêter</button>
                </form>
              )}
            </div>

            {suggestions && suggestions.length > 0 && (
              <div className="mt-4 border-t border-washi/10 pt-4">
                <p className="text-sm font-display font-bold text-washi/80 mb-2">Tomes suivants de la série</p>
                <div className="flex gap-3 overflow-x-auto pb-1 -mx-1 px-1">
                  {suggestions.map(s => (
                    <div key={s.isbn13} className="w-20 shrink-0">
                      <div className="aspect-[2/3] rounded bg-ink overflow-hidden relative">
                        {s.coverUrl
                          ? <img src={s.coverUrl} alt="" className="w-full h-full object-cover" onError={(e)=>{ e.currentTarget.style.display="none"; }} />
                          : <div className="w-full h-full grid place-items-center text-washi/30 text-xs">?</div>}
                        {s.owned && <span className="absolute inset-0 bg-black/55 grid place-items-center text-[11px] text-washi/80">✓ possédé</span>}
                      </div>
                      <p className="text-[11px] text-washi/60 mt-1 text-center">T.{s.volumeNo}</p>
                      {s.owned
                        ? <p className="text-[10px] text-washi/30 text-center">dans ta collection</p>
                        : <button disabled={adding === s.isbn13} onClick={() => addSuggestion(s)}
                            className="w-full mt-0.5 bg-vermilion hover:bg-vermilion-600 disabled:opacity-50 rounded text-[11px] py-1">
                            {adding === s.isbn13 ? '…' : '+ Ajouter'}
                          </button>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
