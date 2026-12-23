import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { setCardStatus } from '../../lib/admin';
import { getCard, getRunningOrder, subscribeToCard } from '../../lib/api';
import type { StaffRole } from '../../lib/auth';
import { useServerNow } from '../../lib/clock';
import { draftAt, isStale, loadDraft, storeDraft, type DraftMethod, type ResultDraft } from '../../lib/result';
import { displayName, endOfRoundOutcome, formatClock, periodElapsedSeconds, periodLabel, periodLength, periodState, resultLine, roundLines, winnerSide } from '../../lib/schedule';
import { callOnDeck, endPeriod, pausePeriod, resumePeriod, saveDraft, startPeriod } from '../../lib/scorer';
import type { Card, RunningOrderRow } from '../../lib/types';
import { ResultForm } from './ResultForm';

/** Resolves to whether the action itself worked. */
type Run = (action: () => Promise<unknown>) => Promise<boolean>;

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

  const run: Run = async (action) => {
    setBusy(true);
    setError(null);
    let ok = true;
    try {
      await action();
    } catch (e) {
      ok = false;
      setError((e as Error).message);
    }
    // Reload after a failure too: the action may have worked and only the answer got lost.
    await reload().catch((e: Error) => setError(e.message));
    setBusy(false);
    return ok;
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
          <p><button type="button" disabled={busy} onClick={() => void run(() => setCardStatus(cardId, 'published', 'live'))}>Start card</button></p>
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
              {r.method && <span className="muted">{resultText(r)}</span>}
            </span>
            {live && r.status === 'scheduled' && (
              <button type="button" className="secondary" disabled={busy} aria-label={`Call bout ${r.bout_order} on deck`} onClick={() => void run(() => callOnDeck(r.bout_id))}>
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
              if (window.confirm('Close this card? Nobody can score it after that.')) void run(() => setCardStatus(cardId, 'live', 'closed'));
            }}
          >
            Close card
          </button>
        </p>
      )}
    </main>
  );
}

/** "Ann · 2–0 · Armbar · R2 1:47" or "Draw". */
function resultText(r: RunningOrderRow): string {
  const side = winnerSide(r);
  const winner = side === 'a' ? r.athlete_a_name : side === 'b' ? r.athlete_b_name : null;
  return [winner, resultLine(r)].filter(Boolean).join(' · ');
}

function BoutClock({ row, busy, run }: { row: RunningOrderRow; busy: boolean; run: Run }) {
  const { now, synced, read } = useServerNow(200);
  const [stored, setDraft] = useState<ResultDraft | null>(() => loadDraft(row.bout_id));
  const draft = stored && !isStale(stored, row) ? stored : null;
  const rounds = roundLines(row);
  const state = periodState(row);
  const elapsed = periodElapsedSeconds(row, now) ?? 0;
  const label = (n: number) => periodLabel(n, row.regulation_periods);
  const nextNo = (row.current_period ?? 0) + 1;
  const canStart = row.next_step === 'round' || row.next_step === 'overtime';
  const missedTap = state === 'break' && !row.rounds.some((r) => r.period_no === row.current_period);
  const length = row.current_period ? periodLength(row, row.current_period) : row.round_length_s;
  const timeUp = (state === 'running' || state === 'paused') && elapsed >= length;

  function end() {
    const name = label(row.current_period!);
    const questions = [
      elapsed < length && `Only ${formatClock(elapsed)} of ${formatClock(length)} has passed.`,
      endOfRoundOutcome(row),
    ].filter(Boolean);
    // Ask whenever the round is cut short or its end settles something.
    if (questions.length && !window.confirm(`End ${name} with no submission? ${questions.join(' ')} This can't be undone.`)) return;
    void run(() => endPeriod(row.bout_id));
  }

  function change(d: ResultDraft | null) {
    setDraft(d);
    storeDraft(row.bout_id, d);
  }

  // The clock itself keeps running: if the tap was a mistake, no match time is lost.
  const finish = (method: DraftMethod | null) => change(draftAt(row, read(), method));

  async function save(): Promise<boolean> {
    const ok = await run(() => saveDraft(row.bout_id, draft!));
    if (ok) change(null);
    return ok;
  }

  return (
    <section className={`panel clock clock-${state}`} aria-label="Match clock">
      <h2>Bout {row.bout_order}: {row.athlete_a_name} vs {row.athlete_b_name}</h2>
      {row.is_championship && <p className="muted">Championship bout</p>}
      {state !== 'ready' && (
        <>
          <p className="score" aria-label="Rounds won">
            <span>{displayName(row.athlete_a_name)}</span>
            <strong>{row.wins_a} – {row.wins_b}</strong>
            <span>{displayName(row.athlete_b_name)}</span>
          </p>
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

      {draft ? (
        <ResultForm row={row} draft={draft} onChange={change} onDiscard={() => change(null)} onSave={save} />
      ) : (
      <>
      {(state === 'running' || state === 'paused') && (
        <button type="button" className="tap" onClick={() => finish('submission')}>TAP</button>
      )}
      <div className="clock-buttons">
        {state === 'running' && <button type="button" disabled={busy} onClick={() => void run(() => pausePeriod(row.bout_id))}>Pause</button>}
        {state === 'paused' && <button type="button" disabled={busy} onClick={() => void run(() => resumePeriod(row.bout_id))}>Resume</button>}
        {(state === 'running' || state === 'paused') && <button type="button" className="secondary" disabled={busy} onClick={end}>End {label(row.current_period!)}</button>}
        {(state === 'ready' || state === 'break') && canStart && (
          <button type="button" disabled={busy} onClick={() => void run(() => startPeriod(row.bout_id))}>Start {label(nextNo)}</button>
        )}
      </div>
      {row.next_step === 'ref_decision' && (
        <button type="button" className="big" onClick={() => finish('ref_decision')}>Enter referee decision</button>
      )}
      {state !== 'ready' && <button type="button" className="link-button other-result" onClick={() => finish(null)}>DQ, forfeit or injury</button>}
      {missedTap && (
        <button type="button" className="link-button other-result" onClick={() => finish('submission')}>Missed a tap in {label(row.current_period!)}?</button>
      )}
      </>
      )}
      {rounds.length > 0 && <ul className="rounds" aria-label="Rounds">{rounds.map((line) => <li key={line}>{line}</li>)}</ul>}
    </section>
  );
}
