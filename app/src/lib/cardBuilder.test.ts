import { describe, expect, it } from 'vitest';
import { athleteLabel, availableAthletes, localDate, nextBoutOrder } from './cardBuilder';
import type { AthleteOption, RunningOrderRow } from './types';

const row = (bout_order: number, athlete_a: string, athlete_b: string) =>
  ({ bout_order, athlete_a, athlete_b }) as RunningOrderRow;
const athlete = (id: string, over: Partial<AthleteOption> = {}): AthleteOption => ({
  athlete_id: id, display_name: id, consent_publish: true, gym: null, ...over,
});

describe('card builder', () => {
  it('numbers the next bout after the highest, even with gaps', () => {
    expect(nextBoutOrder([])).toBe(1);
    expect(nextBoutOrder([row(1, 'a', 'b'), row(4, 'c', 'd')])).toBe(5);
  });

  it('leaves out athletes already on the card', () => {
    const left = availableAthletes([athlete('a'), athlete('b'), athlete('c')], [row(1, 'a', 'b')]);
    expect(left.map((a) => a.athlete_id)).toEqual(['c']);
  });

  it('labels athletes with gym and consent', () => {
    expect(athleteLabel(athlete('Sam', { gym: 'Gym A' }))).toBe('Sam (Gym A)');
    expect(athleteLabel(athlete('Sam', { consent_publish: false }))).toBe('Sam (no gym) · hidden from public');
  });

  it('formats the local date', () => {
    expect(localDate(new Date(2027, 0, 9, 23, 30))).toBe('2027-01-09');
  });
});
