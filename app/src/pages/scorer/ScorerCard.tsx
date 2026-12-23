import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { setCardStatus } from '../../lib/admin';
import { getCard, getRunningOrder, subscribeToCard } from '../../lib/api';
import type { StaffRole } from '../../lib/auth';
import { useServerNow } from '../../lib/clock';
import { formatClock, periodElapsedSeconds, periodLabel, periodLength, periodState } from '../../lib/schedule';
import { callOnDeck, endPeriod, pausePeriod, resumePeriod, startPeriod } from '../../lib/scorer';
import type { Card, RunningOrderRow } from '../../lib/types';

type Run = (action: () => Promise<unknown>) => void;

export function ScorerCard() {
  const { cardId = '' } = useParams();
  const role = useOutletContext<StaffRole>();
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [rows, setRows] = useState<RunningOrderRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    // Several reloads can overlap (our own tap plus live updates). Only the
    // newest may win, or the clock could jump back to an older state.
    const mine = ++latest.current;
    const [c, r] = await Promise.all([getCard(cardId), getRunningOrder(cardId)]);
    if (mine !== latest.current) return;
    setCard(c);
    setRows(r);
  }, [cardId]);

  useEffect(() => {
    const refresh = () => void reload().catch((e: Error) => setError(e.message));
    refresh();
    return subscribeToCard(cardId, refresh);
  }, [cardId, reload]);

  const run: Run = (action) => {
    setBusy(true);
    setError(null);
    void action()
      .catch((e: Error) => setError(e.message))
      // Reload after a failure too: the action may have worked and only the answer got lost.
      .then(reload)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  if (card === undefined) {
    return <main className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="muted">Loading…</p>}</main>;
  }
  if (card === null) return <main className="page"><p>No such card.</p><Link to="/scorer">All cards</Link></main>;

  const live = card.status === 'live';
  const current = rows.find((r) => r.status === 'live') ?? rows.find((r) => r.status === 'on_deck');

  return (
    <main className="page">
      <Link to="/scorer" className="back">← Cards</Link>
      <header className="page-header"><h1>{card.title}</h1></header>
      <div className="publish-row">
        <span className={`pill pill-${card.status}`}>{card.status}</span>
        <Link to={`/card/${cardId}`}>Public page</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}

      {card.status === 'published' && (
        role === 'admin' ? (
          <p><button type="button" disabled={busy} onClick={() => run(() => setCardStatus(cardId, 'published', 'live'))}>Start card</button></p>
        ) : (
          <p>An admin has to start this card before you can score it.</p>
        )
      )}
      {(card.status === 'draft' || card.status === 'closed') && <p>This card is {card.status}, so it can't be scored.</p>}

      {live && (current ? <BoutClock key={current.bout_id} row={current} busy={busy} run={run} /> : <p className="muted">Call a bout on deck to begin.</p>)}

      <h2>Running order</h2>
      <ol className="admin-bouts">
        {rows.map((r) => (
          <li key={r.bout_id}>
            <span>
              <strong>{r.bout_order}. {r.athlete_a_name} vs {r.athlete_b_name}</strong>
              <span className={`pill pill-${r.status}`}>{r.status.replace('_', ' ')}</span>
            </span>
            {live && r.status === 'scheduled' && (
              <button type="button" className="secondary" disabled={busy} aria-label={`Call bout ${r.bout_order} on deck`} onClick={() => run(() => callOnDeck(r.bout_id))}>
                On deck
              </button>
            )}
          </li>
        ))}
      </ol>

      {live && role === 'admin' && (
        <p className="close-card">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Close this card? Nobody can score it after that.')) run(() => setCardStatus(cardId, 'live', 'closed'));
            }}
          >
            Close card
          </button>
        </p>
      )}
    </main>
  );
}

function BoutClock({ row, busy, run }: { row: RunningOrderRow; busy: boolean; run: Run }) {
  const { now, synced } = useServerNow(200);
  const state = periodState(row);
  const elapsed = periodElapsedSeconds(row, now) ?? 0;
  const label = (n: number) => periodLabel(n, row.regulation_periods);
  const nextNo = (row.current_period ?? 0) + 1;
  // Overtime needs a length, which stays empty until the league picks a format.
  const canStart = nextNo <= row.regulation_periods || row.ot_length_s !== null;
  const length = row.current_period ? periodLength(row, row.current_period) : row.round_length_s;
  const timeUp = (state === 'running' || state === 'paused') && elapsed >= length;

  function end() {
    const early = elapsed < length;
    if (early && !window.confirm(`Only ${formatClock(elapsed)} of ${formatClock(length)} has passed. End ${label(row.current_period!)} now? This can't be undone.`)) return;
    run(() => endPeriod(row.bout_id));
  }

  return (
    <section className={`panel clock clock-${state}`} aria-label="Match clock">
      <h2>Bout {row.bout_order}: {row.athlete_a_name} vs {row.athlete_b_name}</h2>
      {state !== 'ready' && (
        <>
          <p className="clock-label">
            {label(row.current_period!)}
            {state === 'paused' && ' · paused'}
            {state === 'break' && ' ended'}
            {timeUp && ' · time'}
          </p>
          {state !== 'break' && (
            <>
              <p className="clock-time" role="timer">{formatClock(elapsed)}</p>
              <p className="muted">{formatClock(Math.ceil(length - elapsed))} left</p>
            </>
          )}
        </>
      )}
      {!synced && <p className="error">Clock not synced with the server yet, so it may be off by a few seconds.</p>}

      <div className="clock-buttons">
        {state === 'running' && <button type="button" disabled={busy} onClick={() => run(() => pausePeriod(row.bout_id))}>Pause</button>}
        {state === 'paused' && <button type="button" disabled={busy} onClick={() => run(() => resumePeriod(row.bout_id))}>Resume</button>}
        {(state === 'running' || state === 'paused') && <button type="button" className="secondary" disabled={busy} onClick={end}>End {label(row.current_period!)}</button>}
        {(state === 'ready' || state === 'break') && canStart && (
          <button type="button" disabled={busy} onClick={() => run(() => startPeriod(row.bout_id))}>Start {label(nextNo)}</button>
        )}
      </div>
      {state === 'break' && !canStart && <p className="muted">Regulation is over, and this bout has no overtime length set.</p>}
    </section>
  );
}
