/*
 * @id      ui.client.stats
 * @do      ecran_statistiques
 * @role    ui
 * @layer   ui
 * @human   Tableau de bord de la collection : compteurs, lecture (pile à lire),
 *          prêts, et répartition par éditeur / séries les plus fournies.
 */
import { useEffect, useState } from 'react';
import { api, type Stats as S } from '../api.ts';

function Tile({ n, label, accent }: { n: number; label: string; accent?: boolean }) {
  return (
    <div className="bg-sumi rounded-xl p-4 text-center">
      <p className={`font-display text-3xl font-black ${accent ? 'text-vermilion' : ''}`}>{n}</p>
      <p className="text-xs text-washi/50 mt-1">{label}</p>
    </div>
  );
}

function Bars({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map(r => r.count), 1);
  return (
    <section className="mt-6">
      <h2 className="font-display font-bold text-washi/80 mb-2">{title}</h2>
      <div className="flex flex-col gap-1.5">
        {rows.map(r => (
          <div key={r.label} className="flex items-center gap-2 text-sm">
            <span className="w-32 shrink-0 truncate text-washi/70">{r.label}</span>
            <div className="flex-1 bg-ink rounded h-5 overflow-hidden">
              <div className="h-full bg-vermilion/70 rounded" style={{ width: `${(r.count / max) * 100}%` }} />
            </div>
            <span className="w-8 text-right tabular-nums text-washi/60">{r.count}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Stats() {
  const [s, setS] = useState<S | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.stats().then(setS).catch(() => setS(null)); }, []);

  async function backfill() {
    setBusy(true); setMsg('Mise à jour des fiches…');
    try { const r = await api.backfill(); setMsg(`${r.updated} / ${r.total} fiches complétées. Recharge la collection.`); }
    catch { setMsg('Échec de la mise à jour.'); } finally { setBusy(false); }
  }

  if (!s) return <div className="p-4 text-washi/40">Chargement…</div>;
  const unread = Math.max(0, s.owned - s.read);

  return (
    <div className="p-4 max-w-2xl mx-auto pb-24">
      <h1 className="font-display font-bold text-xl mb-4">Statistiques</h1>
      <div className="grid grid-cols-3 gap-3">
        <Tile n={s.owned} label="Tomes possédés" accent />
        <Tile n={s.series} label="Séries" />
        <Tile n={s.wanted} label="Souhaités" />
        <Tile n={s.read} label="Lus" />
        <Tile n={unread} label="À lire (PAL)" />
        <Tile n={s.loaned} label="Prêtés" />
      </div>
      <Bars title="Par éditeur" rows={s.byPublisher.map(p => ({ label: p.publisher, count: p.count }))} />
      <Bars title="Séries les plus fournies" rows={s.topSeries.map(p => ({ label: p.series, count: p.count }))} />
      {s.owned === 0 && <p className="text-washi/40 mt-8 text-center">Ajoute des tomes pour voir tes statistiques.</p>}

      {s.owned > 0 && (
        <div className="mt-8 border-t border-washi/10 pt-5">
          <h2 className="font-display font-bold text-washi/80 mb-1">Entretien</h2>
          <p className="text-washi/40 text-xs mb-3">Complète les fiches ajoutées avant les dernières améliorations (synopsis, dessinateur) et uniformise les noms de série.</p>
          <button disabled={busy} onClick={backfill}
            className="bg-sumi border border-washi/15 hover:border-vermilion disabled:opacity-50 rounded-lg px-4 py-2 text-sm">
            {busy ? '…' : 'Compléter les fiches existantes'}
          </button>
          {msg && <p className="text-sm text-washi/60 mt-2">{msg}</p>}
        </div>
      )}
    </div>
  );
}
