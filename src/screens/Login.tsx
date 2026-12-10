/*
 * @id      ui.client.login
 * @do      ecran_connexion
 * @role    ui
 * @layer   ui
 * @human   Connexion ou création de compte. Un seul écran, bascule entre les deux.
 */
import { useState } from 'react';
import { api } from '../api.ts';

export function Login({ onAuth }: { onAuth: (email: string, csrf: string) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = mode === 'login' ? await api.login(email, password) : await api.register(email, password);
      onAuth(r.email, r.csrf);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="min-h-full grid place-items-center p-6">
      <form onSubmit={submit} className="w-full max-w-sm bg-sumi rounded-2xl p-7 shadow-xl">
        <h1 className="font-display text-3xl font-black mb-1">Manga<span className="text-vermilion">棚</span></h1>
        <p className="text-washi/50 text-sm mb-6">Ta collection, tes prêts, en librairie.</p>
        {error && <p className="bg-vermilion/15 text-vermilion text-sm rounded-lg px-3 py-2 mb-4">{error}</p>}
        <label className="block text-sm mb-3">Adresse e-mail
          <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)}
            className="mt-1 w-full bg-ink border border-washi/15 rounded-lg px-3 py-2 focus:border-vermilion outline-none" />
        </label>
        <label className="block text-sm mb-5">Mot de passe
          <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={8}
            value={password} onChange={e => setPassword(e.target.value)}
            className="mt-1 w-full bg-ink border border-washi/15 rounded-lg px-3 py-2 focus:border-vermilion outline-none" />
        </label>
        <button disabled={busy} className="w-full bg-vermilion hover:bg-vermilion-600 disabled:opacity-50 rounded-lg py-2.5 font-semibold transition">
          {busy ? '…' : mode === 'login' ? 'Se connecter' : 'Créer le compte'}
        </button>
        <button type="button" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
          className="w-full text-washi/50 text-sm mt-4 hover:text-washi">
          {mode === 'login' ? 'Pas encore de compte ? En créer un' : 'Déjà un compte ? Se connecter'}
        </button>
      </form>
    </div>
  );
}
