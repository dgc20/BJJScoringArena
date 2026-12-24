// Pure functions for the public card view: labels, result lines and the
// running-order time estimate. No React and no Supabase here, so they're easy to test.

import type { RunningOrderRow } from './types';

/** Gap between one bout ending and the next starting (walk-out, ref check). */
export const CHANGEOVER_S = 120;

/** 107 -> "1:47" */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Period 1-3 -> "R1".."R3"; period 4 with 3 regulation periods -> "OT" (there is only one). */
export function periodLabel(period: number, regulationPeriods: number): string {
  return period <= regulationPeriods ? `R${period}` : 'OT';
}

/** Length in seconds of a period. Mirrors period_length_s in the database. */
export function periodLength(row: RunningOrderRow, period: number): number {
  return period <= row.regulation_periods ? row.round_length_s : row.ot_length_s ?? row.round_length_s;
}

/** ready = no period yet; break = the last one has ended. */
export function periodState(row: RunningOrderRow): 'ready' | 'running' | 'paused' | 'break' {
  if (!row.current_period) return 'ready';
  if (row.period_ended_at) return 'break';
  return row.period_paused_at ? 'paused' : 'running';
}

/**
 * Match clock for the current period: seconds since it started, minus pauses.
 * While paused it stays frozen at the moment of the pause. Null if no period has started.
 */
export function periodElapsedSeconds(row: RunningOrderRow, now: Date): number | null {
  if (!row.current_period || !row.period_started_at) return null;
  const until = row.period_paused_at ? Date.parse(row.period_paused_at) : now.getTime();
  const elapsed = (until - Date.parse(row.period_started_at)) / 1000 - row.period_paused_s;
  return Math.min(Math.max(elapsed, 0), periodLength(row, row.current_period));
}

/** Name to show for an athlete; null means they haven't consented to publishing. */
export function displayName(name: string | null): string {
  return name ?? 'Athlete TBA';
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** One-line result, e.g. "2–1 · Rear naked choke · R3 1:47". Null if no result yet. */
export function resultLine(row: RunningOrderRow): string | null {
  switch (row.method) {
    case null:
      return null;
    case 'submission':
      // Imported results have no rounds, so no score. An overtime win was 0–0 or 1–1 before it.
      return `${row.wins_a === row.wins_b ? '' : `${scoreLine(row)} · `}${capitalize(row.sub_name ?? 'Submission')} · ${periodLabel(row.sub_period ?? 1, row.regulation_periods)} ${formatClock(row.sub_time_s ?? 0)}`;
    case 'draw':
      return 'Draw';
    case 'dq':
      return 'Win by DQ';
    case 'forfeit':
      return 'Win by forfeit';
    case 'injury':
      return 'Injury stoppage';
    case 'no_decision':
      return 'No decision';
    case 'ref_decision':
      return 'Referee decision';
  }
}

/** Rounds won, the winner's (or leader's) first: "2–1". */
function scoreLine(row: RunningOrderRow): string {
  return `${Math.max(row.wins_a, row.wins_b)}–${Math.min(row.wins_a, row.wins_b)}`;
}

/** Finished rounds in order: "R1 Sam Rivera · armbar 1:47", "R2 draw". */
export function roundLines(row: RunningOrderRow): string[] {
  const lines: string[] = [];
  // Imported bouts have no clock history, only the rounds that were won.
  const last = row.current_period ?? Math.max(0, ...row.rounds.map((r) => r.period_no));
  for (let n = 1; n <= last; n++) {
    const f = row.rounds.find((r) => r.period_no === n);
    const label = periodLabel(n, row.regulation_periods);
    if (f) {
      const name = f.winner_id === row.athlete_a ? row.athlete_a_name : row.athlete_b_name;
      lines.push(`${label} ${displayName(name)} · ${f.sub_name} ${formatClock(f.time_s)}`);
    } else if (n < last || (row.period_ended_at && !wasStopped(row))) {
      lines.push(`${label} ${n > row.regulation_periods ? 'no submission' : 'draw'}`);
    }
  }
  return lines;
}

/** A DQ, forfeit or injury cuts the last round short, so that round isn't a draw. */
function wasStopped(row: RunningOrderRow): boolean {
  return row.method === 'dq' || row.method === 'forfeit' || row.method === 'injury';
}

/**
 * What ending the current round without a submission leads to, for the "are you
 * sure" question. Null when the bout just goes on to the next round. The
 * database decides for real (bout_outcome).
 */
export function endOfRoundOutcome(row: RunningOrderRow): string | null {
  const n = row.current_period ?? 0;
  if (n < row.regulation_periods) return null;
  if (n > row.regulation_periods) {
    return row.is_championship ? 'The referee then picks the winner.' : 'The bout ends as a no decision.';
  }
  if (row.wins_a !== row.wins_b) {
    return `${displayName(row.wins_a > row.wins_b ? row.athlete_a_name : row.athlete_b_name)} wins the bout ${scoreLine(row)}.`;
  }
  return row.wins_a === 0 && !row.is_championship ? 'The bout ends as a draw.' : 'The bout goes to overtime.';
}

/** Which side won: 'a', 'b', or null (draw / no result). */
export function winnerSide(row: RunningOrderRow): 'a' | 'b' | null {
  if (!row.winner_id) return null;
  return row.winner_id === row.athlete_a ? 'a' : row.winner_id === row.athlete_b ? 'b' : null;
}

/** Expected length of a bout that goes the full regulation distance. */
function regulationLength(row: RunningOrderRow): number {
  return row.regulation_periods * row.round_length_s;
}

/**
 * Average real duration (first period start -> last period end) of finished bouts
 * on this card. Falls back to full regulation length when nothing has finished.
 */
export function averageBoutSeconds(rows: RunningOrderRow[]): number {
  const done = rows.filter((r) => r.status === 'final' && r.first_started_at && r.last_ended_at);
  if (done.length === 0) {
    return rows.length ? Math.max(...rows.map(regulationLength)) : 0;
  }
  const total = done.reduce(
    (sum, r) => sum + (Date.parse(r.last_ended_at!) - Date.parse(r.first_started_at!)) / 1000,
    0,
  );
  return total / done.length;
}

/**
 * Estimated start time for every bout that hasn't started yet.
 *
 * Starting point, in order of preference:
 *   1. a live bout: its start + average bout length + changeover
 *   2. the last finished bout: its end + changeover
 *   3. nothing has happened: the first bout's scheduled est_start (or no estimate)
 * Each later bout adds average bout length + changeover. Never earlier than `now`.
 */
export function estimateStarts(rows: RunningOrderRow[], now: Date): Map<string, Date | null> {
  const ordered = [...rows].sort((x, y) => x.bout_order - y.bout_order);
  const avg = averageBoutSeconds(ordered);
  const step = (avg + CHANGEOVER_S) * 1000;
  const result = new Map<string, Date | null>();

  const live = ordered.find((r) => r.status === 'live' && r.first_started_at);
  const finished = ordered.filter((r) => r.status === 'final' && r.last_ended_at);
  const lastFinished = finished.length ? finished[finished.length - 1] : undefined;

  let cursor: number | null = null;
  if (live) {
    cursor = Date.parse(live.first_started_at!) + step;
  } else if (lastFinished) {
    cursor = Date.parse(lastFinished.last_ended_at!) + CHANGEOVER_S * 1000;
  }

  for (const row of ordered) {
    if (row.status !== 'scheduled' && row.status !== 'on_deck') continue;
    if (cursor === null) {
      // Card hasn't started: trust the scheduled time for the first bout, then chain.
      cursor = row.est_start ? Date.parse(row.est_start) : null;
      if (cursor === null) {
        result.set(row.bout_id, null);
        continue;
      }
    }
    cursor = Math.max(cursor, now.getTime());
    result.set(row.bout_id, new Date(cursor));
    cursor += step;
  }
  return result;
}

/** How many bouts still have to happen before this one (for "Find me"). */
export function boutsAhead(rows: RunningOrderRow[], boutId: string): number {
  const target = rows.find((r) => r.bout_id === boutId);
  if (!target) return 0;
  return rows.filter(
    (r) =>
      r.bout_order < target.bout_order && (r.status === 'scheduled' || r.status === 'on_deck' || r.status === 'live'),
  ).length;
}
