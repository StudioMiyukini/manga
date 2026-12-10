/*
 * @id      ui.client.loans
 * @do      ecran_prets
 * @role    ui
 * @layer   ui
 * @human   Vue des prêts : ce qui est dehors en premier (avec depuis quand), puis
 *          l'historique rendu. Un bouton « rendu » clôt un prêt actif.
 */
import { useEffect, useState } from 'react';
import { api, type Loan } from '../api.ts';

function since(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return days <= 0 ? "aujourd'hui" : days === 1 ? 'depuis 1 jour' : `depuis ${days} jours`;
}

export function Loans() {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    try { setLoans((await api.listLoans()).loans); } finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, []);

  const active = loans.filter(l => !l.returned_at);
  const past = loans.filter(l => l.returned_at);

  return (
    <div className="p-4 max-w-2xl mx-auto pb-24">
      <h1 className="font-display font-bold text-xl mb-4">Prêts</h1>
      {loading ? <p className="text-washi/40">Chargement…</p> : (
        <>
          {active.length === 0 && <p className="text-washi/40 mb-6">Aucun tome prêté en ce moment.</p>}
          {active.map(l => (
            <div key={l.id} className="flex items-center gap-3 bg-sumi rounded-xl p-3 mb-2">
              {l.cover_url && <img src={l.cover_url} alt="" className="w-10 rounded object-cover" onError={(e)=>{ e.currentTarget.style.display="none"; }} />}
              <div className="flex-1 text-sm">
                <p className="font-semibold">{l.series_title || l.title}{l.volume_no != null ? ` · T.${l.volume_no}` : ''}</p>
                <p className="text-washi/50">à {l.borrower_name} · {since(l.lent_at)}</p>
              </div>
              <button onClick={async () => { await api.returnItem(l.item_id); reload(); }}
                className="bg-vermilion rounded-lg px-3 py-1.5 text-sm">Rendu</button>
            </div>
          ))}

          {past.length > 0 && (
            <>
              <h2 className="text-washi/40 text-sm mt-6 mb-2 uppercase tracking-wider">Historique</h2>
              {past.map(l => (
                <div key={l.id} className="flex items-center gap-3 py-2 text-sm text-washi/50 border-b border-washi/5">
                  <span className="flex-1">{l.series_title || l.title}{l.volume_no != null ? ` · T.${l.volume_no}` : ''} — {l.borrower_name}</span>
                  <span>rendu</span>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
