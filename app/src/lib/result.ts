// Pure helpers for entering a result. The checks here only help the scorer
// fill in the form; the database repeats them all.

import { displayName, formatClock, periodElapsedSeconds, periodLabel, periodLength } from './schedule';
import type { ResultMethod, RunningOrderRow } from './types';

/** A result being filled in. Nothing is saved until the scorer confirms. */
export interface ResultDraft {
  method: ResultMethod | null;
  winner_id: string | null;
  sub_type_id: number | null;
  sub_period: number;
  sub_time_s: number;
}

/** Freezes the round and match time at the moment of the tap. */
export function draftAt(row: RunningOrderRow, now: Date, method: ResultMethod | null): ResultDraft {
  const period = row.current_period ?? 1;
  // Between rounds the clock has no meaning; the round's full length is the best guess.
  const elapsed = row.period_ended_at ? periodLength(row, period) : periodElapsedSeconds(row, now) ?? 0;
  return { method, winner_id: null, sub_type_id: null, sub_period: period, sub_time_s: Math.floor(elapsed) };
}

/** What is still missing or impossible, in plain words. Null when it can be saved. */
export function draftProblem(d: ResultDraft, row: RunningOrderRow): string | null {
  if (!d.method) return 'Choose how the bout ended.';
  if (d.method !== 'draw' && !d.winner_id) return 'Choose the winner.';
  if (d.method === 'submission') {
    if (!d.sub_type_id) return 'Choose the submission.';
    const length = periodLength(row, d.sub_period);
    if (!Number.isInteger(d.sub_time_s) || d.sub_time_s < 0 || d.sub_time_s > length) {
      return `The time must be between 0:00 and ${formatClock(length)}.`;
    }
  }
  return null;
}

/** The columns to save. Fields that don't belong to the method are left empty, as the table requires. */
export function resultColumns(d: ResultDraft) {
  const sub = d.method === 'submission';
  return {
    method: d.method,
    winner_id: d.method === 'draw' ? null : d.winner_id,
    sub_type_id: sub ? d.sub_type_id : null,
    sub_period: sub ? d.sub_period : null,
    sub_time_s: sub ? d.sub_time_s : null,
  };
}

/** One sentence to check before saving, e.g. "Sam wins by armbar, R2 1:47". */
export function describeDraft(d: ResultDraft, row: RunningOrderRow, subName: string): string {
  if (d.method === 'draw') return 'Draw';
  const winner = displayName(d.winner_id === row.athlete_a ? row.athlete_a_name : row.athlete_b_name);
  if (d.method === 'submission') {
    return `${winner} wins by ${subName}, ${periodLabel(d.sub_period, row.regulation_periods)} ${formatClock(d.sub_time_s)}`;
  }
  const how = { dq: 'DQ', forfeit: 'forfeit', injury: 'injury stoppage' }[d.method as 'dq' | 'forfeit' | 'injury'];
  return `${winner} wins by ${how}`;
}

// The draft is kept on the phone, so a reload mid-form doesn't lose the time of the tap.
const key = (boutId: string) => `result-draft-${boutId}`;

export function loadDraft(boutId: string): ResultDraft | null {
  try {
    return JSON.parse(localStorage.getItem(key(boutId)) ?? 'null') as ResultDraft | null;
  } catch {
    return null;
  }
}

export function storeDraft(boutId: string, draft: ResultDraft | null): void {
  try {
    if (draft) localStorage.setItem(key(boutId), JSON.stringify(draft));
    else localStorage.removeItem(key(boutId));
  } catch {
    // Storage blocked or full: the form still works, it just won't survive a reload.
  }
}
