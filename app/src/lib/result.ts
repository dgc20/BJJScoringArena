// Pure helpers for entering a submission or another way a bout can end. The
// checks here only help the scorer fill in the form; the database repeats them all.

import { displayName, formatClock, periodElapsedSeconds, periodLabel, periodLength } from './schedule';
import type { RunningOrderRow } from './types';

/**
 * What a scorer can enter. A submission wins the round; the rest end the bout.
 * Draws and no decisions are missing on purpose: the database works those out.
 */
export type DraftMethod = 'submission' | 'dq' | 'forfeit' | 'injury' | 'ref_decision';

/** An entry being filled in. Nothing is saved until the scorer confirms. */
export interface ResultDraft {
  method: DraftMethod | null;
  winner_id: string | null;
  sub_type_id: number | null;
  period_no: number;
  time_s: number;
}

/** Freezes the round and match time at the moment of the tap. */
export function draftAt(row: RunningOrderRow, now: Date, method: DraftMethod | null): ResultDraft {
  const period = row.current_period ?? 1;
  // Entered after the round ended: a tap that was missed is most likely at the buzzer.
  const elapsed = row.period_ended_at ? periodLength(row, period) : periodElapsedSeconds(row, now) ?? 0;
  return { method, winner_id: null, sub_type_id: null, period_no: period, time_s: Math.floor(elapsed) };
}

/** True when the bout has moved on, e.g. the round was saved from another phone. */
export function isStale(d: ResultDraft, row: RunningOrderRow): boolean {
  return d.period_no !== row.current_period
    || (d.method === 'submission' && row.rounds.some((r) => r.period_no === d.period_no));
}

/** What is still missing or impossible, in plain words. Null when it can be saved. */
export function draftProblem(d: ResultDraft, row: RunningOrderRow): string | null {
  if (!d.method) return 'Choose how the bout ended.';
  if (!d.winner_id) return 'Choose the winner.';
  if (d.method === 'submission') {
    if (!d.sub_type_id) return 'Choose the submission.';
    const length = periodLength(row, d.period_no);
    if (!Number.isInteger(d.time_s) || d.time_s < 0 || d.time_s > length) {
      return `The time must be between 0:00 and ${formatClock(length)}.`;
    }
  }
  return null;
}

/** One sentence to check before saving, e.g. "Sam wins R2 by armbar, 1:47". */
export function describeDraft(d: ResultDraft, row: RunningOrderRow, subName: string): string {
  const winner = displayName(d.winner_id === row.athlete_a ? row.athlete_a_name : row.athlete_b_name);
  switch (d.method) {
    case 'submission':
      return `${winner} wins ${periodLabel(d.period_no, row.regulation_periods)} by ${subName}, ${formatClock(d.time_s)}`;
    case 'ref_decision':
      return `${winner} wins the bout by referee decision`;
    case 'injury':
      return `${winner} wins the bout by injury stoppage`;
    default:
      return `${winner} wins the bout by ${d.method === 'dq' ? 'DQ' : 'forfeit'}`;
  }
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
