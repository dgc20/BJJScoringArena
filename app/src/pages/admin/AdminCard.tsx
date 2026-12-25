import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { createAthlete, createBout, listAthletes, listGyms, removeBout, reorderBouts, setCardStatus } from '../../lib/admin';
import { getCard, getRunningOrder } from '../../lib/api';
import { athleteLabel, availableAthletes, canMove, localDate, moveBout, nextBoutOrder, orderNumbers } from '../../lib/cardBuilder';
import type { AthleteOption, Card, RunningOrderRow } from '../../lib/types';
import { formatDate } from '../CardList';

const BELTS = ['white', 'blue', 'purple', 'brown', 'black'];

export function AdminCard() {
  const { cardId = '' } = useParams();
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [rows, setRows] = useState<RunningOrderRow[]>([]);
  const [athletes, setAthletes] = useState<AthleteOption[]>([]);
  const [gyms, setGyms] = useState<string[]>([]);
  const [draftOrder, setDraftOrder] = useState<RunningOrderRow[] | null>(null); // set while changing the order
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const [c, r, a, g] = await Promise.all([getCard(cardId), getRunningOrder(cardId), listAthletes(), listGyms()]);
    setCard(c);
    setRows(r);
    setAthletes(a);
    setGyms(g.map((x) => x.name));
  }, [cardId]);

  useEffect(() => {
    reload().catch((e: Error) => setError(e.message));
  }, [reload]);

  /** Runs one change, then reloads so the screen shows what the database has. */
  async function run(change: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    let ok = true;
    try {
      await change();
    } catch (e) {
      ok = false;
      setError((e as Error).message);
    }
    await reload().catch((e: Error) => setError(e.message));
    setBusy(false);
    return ok;
  }

  if (card === undefined) {
    return <main className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="muted">Loading…</p>}</main>;
  }
  if (card === null) {
    return <main className="page"><p>No such card.</p><Link to="/admin">All cards</Link></main>;
  }

  const editable = card.status === 'draft' || card.status === 'published';
  // Also while the card is live: a late athlete is the usual reason to change the order.
  const canReorder = card.status !== 'closed' && rows.filter(canMove).length > 1;
  const shown = draftOrder ?? rows;
  const numbers = draftOrder ? orderNumbers(draftOrder) : rows.map((r) => r.bout_order);

  async function saveOrder(order: RunningOrderRow[]) {
    // Kept after a failure, so a dropped connection doesn't lose the new order.
    if (await run(() => reorderBouts(cardId, order.map((r) => r.bout_id)))) setDraftOrder(null);
  }

  return (
    <main className="page">
      <Link to="/admin" className="back">← Cards</Link>
      <header className="page-header">
        <h1>{card.title}</h1>
        <p className="muted">{formatDate(card.event_date)}{card.venue ? ` · ${card.venue.name}` : ''}</p>
      </header>

      <div className="publish-row">
        <span className={`pill pill-${card.status}`}>{card.status}</span>
        {card.status === 'draft' && (
          <button type="button" disabled={busy || rows.length === 0} onClick={() => void run(() => setCardStatus(cardId, 'draft', 'published'))}>
            Publish
          </button>
        )}
        {card.status === 'published' && (
          <>
            <Link to={`/card/${cardId}`}>View public page</Link>
            <Link to={`/scorer/card/${cardId}`}>Score this card</Link>
            <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => setCardStatus(cardId, 'published', 'draft'))}>
              Unpublish
            </button>
          </>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="heading-row">
        <h2>Bouts</h2>
        {canReorder && !draftOrder && (
          <button type="button" className="secondary" disabled={busy} onClick={() => setDraftOrder(rows)}>Change order</button>
        )}
      </div>
      {rows.length === 0 && <p className="muted">No bouts yet.</p>}
      {draftOrder && <p className="muted">Move the bouts, then save. Bouts already called or finished keep their place.</p>}
      <ol className="admin-bouts">
        {shown.map((r, i) => (
          <li key={r.bout_id}>
            <span>
              <strong>{numbers[i]}. {r.athlete_a_name} vs {r.athlete_b_name}</strong>
              <span className="muted">
                {[r.is_main_event && 'Main event', r.is_championship && 'Championship', r.weight_lb && `${r.weight_lb} lb`, `${r.regulation_periods} × ${r.round_length_s / 60} min`]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {draftOrder && canMove(r) && (
              <span className="move-buttons">
                {([-1, 1] as const).map((step) => {
                  const moved = moveBout(draftOrder, i, step);
                  return (
                    <button
                      key={step}
                      type="button"
                      className="secondary"
                      disabled={busy || !moved}
                      aria-label={`Move ${r.athlete_a_name} vs ${r.athlete_b_name} ${step < 0 ? 'up' : 'down'}`}
                      onClick={() => setDraftOrder(moved)}
                    >
                      {step < 0 ? '↑' : '↓'}
                    </button>
                  );
                })}
              </span>
            )}
            {!draftOrder && editable && r.status === 'scheduled' && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                aria-label={`Remove bout ${r.bout_order}`}
                onClick={() => {
                  if (window.confirm(`Remove bout ${r.bout_order}: ${r.athlete_a_name} vs ${r.athlete_b_name}?`)) {
                    void run(() => removeBout(r.bout_id));
                  }
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>
      {draftOrder && (
        <div className="save-order">
          <button type="button" disabled={busy} onClick={() => void saveOrder(draftOrder)}>Save order</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setDraftOrder(null); setError(null); }}>Cancel</button>
        </div>
      )}

      {editable && !draftOrder && (
        <>
          <NewBoutForm cardId={cardId} rows={rows} athletes={availableAthletes(athletes, rows)} busy={busy} run={run} />
          <NewAthleteForm gyms={gyms} busy={busy} run={run} />
        </>
      )}
    </main>
  );
}

type Run = (change: () => Promise<unknown>) => Promise<boolean>;

function NewBoutForm(props: { cardId: string; rows: RunningOrderRow[]; athletes: AthleteOption[]; busy: boolean; run: Run }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [beltA, setBeltA] = useState('');
  const [beltB, setBeltB] = useState('');
  const [weight, setWeight] = useState('');
  const [minutes, setMinutes] = useState('5');
  const [main, setMain] = useState(false);
  const [championship, setChampionship] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await props.run(() =>
      createBout({
        card_id: props.cardId,
        bout_order: nextBoutOrder(props.rows),
        athlete_a: a,
        belt_a: beltA || null,
        athlete_b: b,
        belt_b: beltB || null,
        weight_lb: weight ? Number(weight) : null,
        round_length_s: Math.round(Number(minutes) * 60),
        is_main_event: main,
        is_championship: championship,
      }),
    );
    if (!ok) return;
    // Round length stays: it's usually the same for the whole card.
    setA('');
    setB('');
    setBeltA('');
    setBeltB('');
    setWeight('');
    setMain(false);
    setChampionship(false);
  }

  const athleteSelect = (label: string, value: string, set: (v: string) => void, other: string) => (
    <label>
      {label}
      <select required value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Choose…</option>
        {props.athletes.filter((x) => x.athlete_id !== other).map((x) => (
          <option key={x.athlete_id} value={x.athlete_id}>{athleteLabel(x)}</option>
        ))}
      </select>
    </label>
  );
  const beltSelect = (label: string, value: string, set: (v: string) => void) => (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Not set</option>
        {BELTS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </label>
  );

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>Add bout {nextBoutOrder(props.rows)}</h2>
      {athleteSelect('Athlete A', a, setA, b)}
      {beltSelect('Belt A', beltA, setBeltA)}
      {athleteSelect('Athlete B', b, setB, a)}
      {beltSelect('Belt B', beltB, setBeltB)}
      <label>Weight in lb (optional)<input type="number" min="1" max="999" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
      <label>Round length in minutes<input type="number" required min="0.5" step="0.5" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} /> Main event</label>
      <label className="check"><input type="checkbox" checked={championship} onChange={(e) => setChampionship(e.target.checked)} /> Championship bout (overtime if nobody leads, then a referee decision)</label>
      <button type="submit" disabled={props.busy}>Add bout</button>
    </form>
  );
}

function NewAthleteForm({ gyms, busy, run }: { gyms: string[]; busy: boolean; run: Run }) {
  const [name, setName] = useState('');
  const [gym, setGym] = useState('');
  const [consent, setConsent] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaved(null);
    const ok = await run(() => createAthlete({ name: name.trim(), gym: gym.trim(), consent, today: localDate(new Date()) }));
    if (!ok) return;
    setSaved(name.trim());
    setName('');
    setGym('');
    setConsent(false);
  }

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>New athlete</h2>
      <p className="muted">Only for someone who isn't in the athlete list above yet. To fix a name or gym, go to <Link to="/admin/athletes">Athletes</Link>.</p>
      <label>Name<input required pattern=".*\S.*" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>
        Gym (optional)
        <input list="gyms" value={gym} onChange={(e) => setGym(e.target.value)} />
        <datalist id="gyms">{gyms.map((g) => <option key={g} value={g} />)}</datalist>
      </label>
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Agreed to have their name shown publicly
      </label>
      {saved && <p role="status">{saved} added. You can pick them for a bout now.</p>}
      <button type="submit" disabled={busy}>Save athlete</button>
    </form>
  );
}
