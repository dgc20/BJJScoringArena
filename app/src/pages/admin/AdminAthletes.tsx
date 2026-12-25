import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { listAthletes, listGyms, updateAthlete } from '../../lib/admin';
import { localDate, searchAthletes } from '../../lib/cardBuilder';
import type { AthleteOption } from '../../lib/types';

export function AdminAthletes() {
  const [athletes, setAthletes] = useState<AthleteOption[] | null>(null);
  const [gyms, setGyms] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [a, g] = await Promise.all([listAthletes(), listGyms()]);
    setAthletes(a);
    setGyms(g.map((x) => x.name));
  }, []);

  useEffect(() => {
    reload().catch((e: Error) => setError(e.message));
  }, [reload]);

  const found = athletes && searchAthletes(athletes, query);

  return (
    <main className="page">
      <Link to="/admin" className="back">← Cards</Link>
      <header className="page-header"><h1>Athletes</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!athletes && !error && <p className="muted">Loading…</p>}
      {found && (
        <>
          <div className="find-me">
            <input type="search" aria-label="Find an athlete" placeholder="Find by name or gym" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {saved && <p role="status">{saved} saved.</p>}
          {found.length === 0 && <p className="muted">{athletes.length === 0 ? 'No athletes yet. Add them from a card.' : 'Nobody matches.'}</p>}
          <ul className="admin-bouts">
            {found.map((a) =>
              a.athlete_id === editing ? (
                <li key={a.athlete_id} className="editing">
                  <EditAthlete
                    athlete={a}
                    onCancel={() => setEditing(null)}
                    onSaved={async (name) => {
                      setEditing(null);
                      setSaved(name);
                      setError(null);
                      await reload().catch((e: Error) => setError(e.message));
                    }}
                  />
                </li>
              ) : (
                <li key={a.athlete_id}>
                  <span>
                    <strong>{a.display_name}</strong>
                    <span className="muted">{a.gym ?? 'No gym'}{!a.consent_publish && ' · hidden from public'}</span>
                  </span>
                  <button type="button" className="secondary" aria-label={`Edit ${a.display_name}`} onClick={() => { setSaved(null); setEditing(a.athlete_id); }}>
                    Edit
                  </button>
                </li>
              ),
            )}
          </ul>
          <datalist id="gyms">{gyms.map((g) => <option key={g} value={g} />)}</datalist>
        </>
      )}
    </main>
  );
}

function EditAthlete({ athlete, onCancel, onSaved }: { athlete: AthleteOption; onCancel: () => void; onSaved: (name: string) => Promise<void> }) {
  const [name, setName] = useState(athlete.display_name);
  const [gym, setGym] = useState(athlete.gym ?? '');
  const [consent, setConsent] = useState(athlete.consent_publish);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updateAthlete(athlete.athlete_id, { name, gym, consent, today: localDate(new Date()) });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    await onSaved(name.trim());
  }

  return (
    <form className="form" onSubmit={submit}>
      <label>Name<input required autoFocus pattern=".*\S.*" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Gym (empty for none)<input list="gyms" value={gym} onChange={(e) => setGym(e.target.value)} /></label>
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Agreed to have their name shown publicly
      </label>
      {athlete.consent_publish && !consent && <p className="warning">Their name will be hidden on every card, past results included.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="publish-row">
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
