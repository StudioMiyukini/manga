/*
 * @id      ui.client.app
 * @do      orchestrer_application
 * @role    orchestration
 * @layer   ui
 * @human   Coquille de l'app : vérifie la session au démarrage, montre la
 *          connexion si besoin, sinon la barre d'onglets (collection, ajout, prêts).
 */
import { useEffect, useState } from 'react';
import { api, setCsrf } from './api.ts';
import { Login } from './screens/Login.tsx';
import { Collection } from './screens/Collection.tsx';
import { AddScan } from './screens/AddScan.tsx';
import { Loans } from './screens/Loans.tsx';
import { Stats } from './screens/Stats.tsx';
import { Agenda } from './screens/Agenda.tsx';

type Tab = 'collection' | 'add' | 'loans' | 'stats' | 'agenda';
type AuthState = { email: string } | null | 'loading';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'collection', label: 'Collection', icon: '棚' },
  { id: 'add', label: 'Ajouter', icon: '＋' },
  { id: 'agenda', label: 'Sorties', icon: '☷' },
  { id: 'loans', label: 'Prêts', icon: '⇄' },
  { id: 'stats', label: 'Stats', icon: '▤' },
];

export function App() {
  const [auth, setAuth] = useState<AuthState>('loading');
  const [tab, setTab] = useState<Tab>('collection');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    api.me().then(r => { setCsrf(r.csrf); setAuth({ email: r.email }); }).catch(() => setAuth(null));
  }, []);

  if (auth === 'loading') return <div className="min-h-full grid place-items-center text-washi/30">…</div>;
  if (auth === null) return <Login onAuth={(email, csrf) => { setCsrf(csrf); setAuth({ email }); }} />;

  async function logout() { await api.logout().catch(() => {}); setAuth(null); }

  return (
    <div className="min-h-full flex flex-col">
      <header className="flex items-center justify-between px-4 py-3 border-b border-washi/10">
        <span className="font-display font-black text-lg">Manga<span className="text-vermilion">棚</span></span>
        <button onClick={logout} className="text-washi/40 text-sm hover:text-washi">Déconnexion</button>
      </header>

      <main className="flex-1">
        {tab === 'collection' && <Collection key={`c${reloadKey}`} />}
        {tab === 'add' && <AddScan onAdded={() => setReloadKey(k => k + 1)} />}
        {tab === 'loans' && <Loans key={`l${reloadKey}`} />}
        {tab === 'stats' && <Stats key={`s${reloadKey}`} />}
        {tab === 'agenda' && <Agenda key={`a${reloadKey}`} />}
      </main>

      <nav className="fixed bottom-0 inset-x-0 bg-sumi/95 backdrop-blur border-t border-washi/10 flex">
        {TABS.map(t => (
          <button key={t.id} onClick={() => { setTab(t.id); if (t.id !== 'add') setReloadKey(k => k + 1); }}
            className={`flex-1 py-2.5 text-center ${tab === t.id ? 'text-vermilion' : 'text-washi/50'}`}>
            <span className="block text-lg font-display">{t.icon}</span>
            <span className="text-[11px]">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
