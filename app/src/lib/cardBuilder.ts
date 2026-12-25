// Pure helpers for the card builder form.

import type { AthleteOption, RunningOrderRow } from './types';

/** New bouts go last. Uses the highest number, not the count, so removed bouts leave no clash. */
export function nextBoutOrder(rows: RunningOrderRow[]): number {
  return Math.max(0, ...rows.map((r) => r.bout_order)) + 1;
}

/** A bout can move until it is called on deck. The database enforces it. */
export const canMove = (r: RunningOrderRow) => r.status === 'scheduled';

/**
 * Swaps a bout with the nearest one above (-1) or below (1) that can still move,
 * so called and finished bouts keep their place. Returns null if there is none.
 */
export function moveBout(rows: RunningOrderRow[], index: number, step: -1 | 1): RunningOrderRow[] | null {
  let to = index + step;
  while (rows[to] && !canMove(rows[to])) to += step;
  if (!canMove(rows[index]) || !rows[to]) return null;
  const moved = [...rows];
  [moved[index], moved[to]] = [rows[to], rows[index]];
  return moved;
}

/** The number each place on the card will have once saved, same as admin_reorder_bouts() does it. */
export function orderNumbers(rows: RunningOrderRow[]): number[] {
  return rows.every(canMove) ? rows.map((_, i) => i + 1) : rows.map((r) => r.bout_order).sort((a, b) => a - b);
}

/** Athletes whose name or gym contains the search text. */
export function searchAthletes(athletes: AthleteOption[], text: string): AthleteOption[] {
  const q = text.trim().toLowerCase();
  return athletes.filter((a) => `${a.display_name} ${a.gym ?? ''}`.toLowerCase().includes(q));
}

/** Athletes not on this card yet. A convenience: the database enforces once per card. */
export function availableAthletes(athletes: AthleteOption[], rows: RunningOrderRow[]): AthleteOption[] {
  const used = new Set(rows.flatMap((r) => [r.athlete_a, r.athlete_b]));
  return athletes.filter((a) => !used.has(a.athlete_id));
}

/** Two athletes can share a name, so the gym is always part of the label. */
export function athleteLabel(a: AthleteOption): string {
  return `${a.display_name} (${a.gym ?? 'no gym'})${a.consent_publish ? '' : ' · hidden from public'}`;
}

/** Local calendar date as YYYY-MM-DD (toISOString would give the UTC date). */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
