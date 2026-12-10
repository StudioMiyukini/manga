/*
 * @id      ui.client.addScan
 * @do      ecran_ajout_par_isbn
 * @role    ui
 * @layer   ui
 * @human   Ajouter un tome : scan caméra OU saisie ISBN. Aperçu des métadonnées
 *          avant d'enregistrer, avec choix possédé/souhaité et date de sortie.
 */
import { useState } from 'react';
import { api, type Meta, type SearchHit } from '../api.ts';
import { Scanner, scannerSupported } from '../components/Scanner.tsx';

export function AddScan({ onAdded }: { onAdded: () => void }) {
  const [scanning, setScanning] = useState(false);
  const [isbn, setIsbn] = useState('');
  const [meta, setMeta] = useState<Meta | null>(null);
  const [status, setStatus] = useState<'owned' | 'wanted'>('owned');
  const [release, setRelease] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [lang, setLang] = useState<'fr' | 'all'>('fr');
  const [sort, setSort] = useState<'tome' | 'date'>('tome');

  const sorted = results ? [...results].sort((a, b) =>
    sort === 'tome'
      ? (a.volumeNo ?? 99999) - (b.volumeNo ?? 99999) || a.title.localeCompare(b.title)
      : (a.date || '9999').localeCompare(b.date || '9999') || (a.volumeNo ?? 0) - (b.volumeNo ?? 0),
  ) : null;

  async function lookup(code: string) {
    setScanning(false); setIsbn(code); setMsg(''); setBusy(true); setMeta(null); setResults(null);
    try {
      const r = await api.lookup(code);
      setMeta(r.meta);
      if (r.meta.source === 'none') setMsg('Aucune métadonnée trouvée — tu peux l\'ajouter quand même, à compléter à la main.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  async function search(overrideLang?: 'fr' | 'all') {
    if (q.trim().length < 2) return;
    const l = overrideLang ?? lang;
    setBusy(true); setMsg(''); setMeta(null); setResults(null);
    try {
      const r = await api.search(q.trim(), l);
      setResults(r.results);
      if (r.results.length === 0) setMsg(l === 'fr'
        ? 'Aucune édition française trouvée — essaie « Toutes les éditions », ou scanne l\'ISBN.'
        : 'Aucun résultat — essaie un autre titre, ou scanne l\'ISBN.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  async function add() {
    setBusy(true); setMsg('');
    try {
      await api.addItem({ isbn, status, releaseDate: release || undefined });
      setMeta(null); setIsbn(''); setRelease('');
      setMsg('Ajouté à la collection ✓');
      onAdded();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="p-4 max-w-md mx-auto pb-24">
      <h1 className="font-display font-bold text-xl mb-4">Ajouter un tome</h1>

      {scanning ? (
        <Scanner onCode={lookup} onClose={() => setScanning(false)} />
      ) : (
        <>
          <button onClick={() => setScanning(true)}
            className="w-full bg-vermilion hover:bg-vermilion-600 rounded-xl py-3 font-semibold mb-3">
            📷 Scanner un code-barres
          </button>
          {!scannerSupported() && <p className="text-washi/40 text-xs mb-3 text-center">Scan non disponible ici — saisis l'ISBN ci-dessous.</p>}

          <form onSubmit={e => { e.preventDefault(); if (isbn.trim()) lookup(isbn.trim()); }} className="flex gap-2 mb-3">
            <input value={isbn} onChange={e => setIsbn(e.target.value)} inputMode="numeric" placeholder="ISBN (978…)"
              className="flex-1 bg-sumi border border-washi/15 rounded-lg px-3 py-2 outline-none focus:border-vermilion font-mono" />
            <button className="bg-sumi border border-washi/15 rounded-lg px-4">Chercher</button>
          </form>

          <div className="flex items-center gap-3 text-washi/30 text-xs my-3"><span className="flex-1 h-px bg-washi/10" />ou par titre / auteur<span className="flex-1 h-px bg-washi/10" /></div>

          <form onSubmit={e => { e.preventDefault(); search(); }} className="flex gap-2 mb-2">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Titre ou auteur (ex. Vinland Saga)"
              className="flex-1 bg-sumi border border-washi/15 rounded-lg px-3 py-2 outline-none focus:border-vermilion" />
            <button className="bg-sumi border border-washi/15 rounded-lg px-4">Rechercher</button>
          </form>
          <div className="flex gap-1 mb-4 text-sm">
            {([['fr', 'Éditions FR'], ['all', 'Toutes les éditions']] as const).map(([v, label]) => (
              <button key={v} type="button"
                onClick={() => { setLang(v); if (q.trim().length >= 2) search(v); }}
                className={`px-3 py-1.5 rounded-full ${lang === v ? 'bg-vermilion text-white' : 'bg-sumi text-washi/60'}`}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      {sorted && sorted.length > 0 && (
        <>
          <div className="flex items-center gap-2 mb-2 text-sm">
            <span className="text-washi/40">{sorted.length} résultats · trier :</span>
            {([['tome', 'Tome'], ['date', 'Date de parution']] as const).map(([v, label]) => (
              <button key={v} type="button" onClick={() => setSort(v)}
                className={`px-2.5 py-1 rounded-full text-xs ${sort === v ? 'bg-vermilion text-white' : 'bg-sumi text-washi/60'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 mb-4">
            {sorted.map(h => (
              <button key={h.isbn13} onClick={() => lookup(h.isbn13)}
                className="flex gap-3 text-left bg-sumi rounded-lg p-2 hover:bg-sumi/70">
                {h.coverUrl
                  ? <img src={h.coverUrl} alt="" className="w-12 rounded object-cover" onError={(e)=>{ e.currentTarget.style.display="none"; }} />
                  : <div className="w-12 aspect-[2/3] rounded bg-ink grid place-items-center text-washi/30 text-xs">?</div>}
                <div className="text-sm min-w-0 flex-1">
                  <p className="font-medium truncate">{h.seriesTitle || h.title}{h.volumeNo != null ? ` · T.${h.volumeNo}` : ''}</p>
                  {h.author && <p className="text-washi/50 truncate">{h.author}</p>}
                  <p className="text-[11px] text-washi/30">{h.date || '—'} · {h.isbn13}</p>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {busy && <p className="text-washi/40 text-sm">…</p>}
      {msg && <p className="text-sm text-washi/70 my-2">{msg}</p>}

      {meta && (
        <div className="bg-sumi rounded-xl p-4 mt-2">
          <div className="flex gap-3">
            {meta.coverUrl
              ? <img src={meta.coverUrl} alt="" className="w-24 rounded-lg object-cover" onError={(e)=>{ e.currentTarget.style.display="none"; }} />
              : <div className="w-24 aspect-[2/3] rounded-lg bg-ink grid place-items-center text-washi/30">?</div>}
            <div className="text-sm flex-1">
              <p className="font-semibold">{meta.title || 'Titre inconnu'}</p>
              {meta.seriesTitle && <p className="text-washi/50">{meta.seriesTitle}{meta.volumeNo != null ? ` · T.${meta.volumeNo}` : ''}</p>}
              {meta.author && <p className="text-washi/50">{meta.author}{meta.illustrator && meta.illustrator !== meta.author ? ` · dessin : ${meta.illustrator}` : ''}</p>}
              <p className="text-xs text-washi/40 mt-1">
                {[meta.publisher, meta.date, meta.pages ? `${meta.pages} p.` : ''].filter(Boolean).join(' · ')}
              </p>
              <p className="font-mono text-xs text-washi/40">{meta.isbn13}</p>
            </div>
          </div>
          {meta.summary && <p className="text-sm text-washi/60 mt-3 line-clamp-4">{meta.summary}</p>}

          <div className="flex gap-1 my-3 text-sm">
            {(['owned', 'wanted'] as const).map(s => (
              <button key={s} onClick={() => setStatus(s)}
                className={`px-3 py-1.5 rounded-full ${status === s ? 'bg-vermilion text-white' : 'bg-ink text-washi/60'}`}>
                {s === 'owned' ? 'Je le possède' : 'Je le souhaite'}
              </button>
            ))}
          </div>
          <label className="block text-sm text-washi/60 mb-3">Date de sortie (optionnel)
            <input type="date" value={release} onChange={e => setRelease(e.target.value)}
              className="mt-1 w-full bg-ink border border-washi/15 rounded-lg px-3 py-2 outline-none focus:border-vermilion" />
          </label>
          <button disabled={busy} onClick={add} className="w-full bg-vermilion hover:bg-vermilion-600 rounded-lg py-2.5 font-semibold">
            Ajouter à ma collection
          </button>
        </div>
      )}
    </div>
  );
}
