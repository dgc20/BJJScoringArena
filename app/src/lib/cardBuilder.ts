// Pure helpers for the card builder form.

import type { AthleteOption, RunningOrderRow } from './types';

/** New bouts go last. Uses the highest number, not the count, so removed bouts leave no clash. */
export function nextBoutOrder(rows: RunningOrderRow[]): number {
  return Math.max(0, ...rows.map((r) => r.bout_order)) + 1;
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
