import { useEffect, useState, type FormEvent } from 'react';
import { describeDraft, draftProblem, type ResultDraft } from '../../lib/result';
import { displayName, periodLabel } from '../../lib/schedule';
import { listSubTypes, type SubType } from '../../lib/scorer';
import type { ResultMethod, RunningOrderRow } from '../../lib/types';

const METHODS: [ResultMethod, string][] = [
  ['submission', 'Submission'],
  ['draw', 'Draw'],
  ['dq', 'DQ'],
  ['forfeit', 'Forfeit'],
  ['injury', 'Injury'],
];
const UNDO_SECONDS = 5;

interface Props {
  row: RunningOrderRow;
  draft: ResultDraft;
  onChange: (d: ResultDraft) => void;
  onDiscard: () => void;
  /** Resolves to false when saving failed, so the form comes back. */
  onSave: () => Promise<boolean>;
}

export function ResultForm({ row, draft, onChange, onDiscard, onSave }: Props) {
  const [subTypes, setSubTypes] = useState<SubType[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null); // null = still editing
  const set = (change: Partial<ResultDraft>) => {
    setProblem(null);
    onChange({ ...draft, ...change });
  };

  useEffect(() => {
    listSubTypes().then(setSubTypes).catch((e: Error) => setProblem(`Couldn't load the submissions: ${e.message}`));
  }, []);

  // Results can't be edited once saved, so saving waits a few seconds for an undo.
  useEffect(() => {
    if (countdown === null || countdown === 0) return;
    const t = setTimeout(() => {
      setCountdown(countdown - 1);
      if (countdown === 1) void onSave().then((ok) => !ok && setCountdown(null));
    }, 1000);
    return () => clearTimeout(t);
    // onSave is left out on purpose: it is new on every clock tick and would restart the second.
  }, [countdown]);

  if (countdown !== null) {
    const subName = subTypes.find((s) => s.sub_type_id === draft.sub_type_id)?.name ?? '';
    return (
      <div className="result-form" role="status">
        <p className="result-summary">{describeDraft(draft, row, subName)}</p>
        {countdown > 0 ? (
          <>
            <p className="muted">Saving in {countdown}…</p>
            <button type="button" className="big" onClick={() => setCountdown(null)}>Undo</button>
          </>
        ) : (
          <p className="muted">Saving…</p>
        )}
      </div>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const p = draftProblem(draft, row);
    setProblem(p);
    if (!p) setCountdown(UNDO_SECONDS);
  }

  const minutes = Math.floor(draft.sub_time_s / 60);
  const seconds = draft.sub_time_s % 60;
  const families = [...new Set(subTypes.map((s) => s.family))];

  return (
    <form className="form result-form" onSubmit={submit} noValidate>
      <fieldset>
        <legend>Result</legend>
        <div className="choices">
          {METHODS.map(([m, label]) => (
            <button key={m} type="button" className="choice" aria-pressed={draft.method === m} onClick={() => set({ method: m })}>{label}</button>
          ))}
        </div>
      </fieldset>

      {draft.method && draft.method !== 'draw' && (
        <fieldset>
          <legend>Winner</legend>
          <div className="choices two">
            {([[row.athlete_a, row.athlete_a_name], [row.athlete_b, row.athlete_b_name]] as const).map(([id, name]) => (
              <button key={id} type="button" className="choice" aria-pressed={draft.winner_id === id} onClick={() => set({ winner_id: id })}>{displayName(name)}</button>
            ))}
          </div>
        </fieldset>
      )}

      {draft.method === 'submission' && (
        <>
          <label>
            Submission
            <select value={draft.sub_type_id ?? ''} onChange={(e) => set({ sub_type_id: Number(e.target.value) || null })}>
              <option value="">Choose…</option>
              {families.map((f) => (
                <optgroup key={f} label={f}>
                  {subTypes.filter((s) => s.family === f).map((s) => <option key={s.sub_type_id} value={s.sub_type_id}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="time-row">
            <label>
              Round
              <select value={draft.sub_period} onChange={(e) => set({ sub_period: Number(e.target.value) })}>
                {Array.from({ length: row.current_period ?? 1 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{periodLabel(n, row.regulation_periods)}</option>
                ))}
              </select>
            </label>
            <label>Minutes<input type="number" inputMode="numeric" min="0" value={minutes} onChange={(e) => set({ sub_time_s: Math.max(0, Math.floor(Number(e.target.value))) * 60 + seconds })} /></label>
            <label>Seconds<input type="number" inputMode="numeric" min="0" max="59" value={seconds} onChange={(e) => set({ sub_time_s: minutes * 60 + Math.min(59, Math.max(0, Math.floor(Number(e.target.value)))) })} /></label>
          </div>
        </>
      )}

      {problem && <p className="error" role="alert">{problem}</p>}
      <button type="submit" className="big">Save result</button>
      <button type="button" className="secondary" onClick={onDiscard}>Not over, keep going</button>
    </form>
  );
}
