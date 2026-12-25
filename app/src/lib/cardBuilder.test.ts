import { describe, expect, it } from 'vitest';
import { athleteLabel, availableAthletes, localDate, moveBout, nextBoutOrder, orderNumbers, searchAthletes } from './cardBuilder';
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

  it('moves a bout past the ones that keep their place', () => {
    const rows = ['scheduled', 'final', 'scheduled', 'scheduled'].map(
      (status, i) => ({ bout_id: 'abcd'[i], bout_order: [1, 2, 4, 5][i], status }) as RunningOrderRow,
    );
    const ids = (r: RunningOrderRow[] | null) => r?.map((x) => x.bout_id).join('');
    expect(ids(moveBout(rows, 3, -1))).toBe('abdc');
    expect(ids(moveBout(rows, 2, -1))).toBe('cbad');
    expect(moveBout(rows, 0, -1)).toBeNull();
    expect(moveBout(rows, 3, 1)).toBeNull();
    expect(moveBout(rows, 1, 1)).toBeNull();
    expect(ids(rows)).toBe('abcd');
  });

  it('closes number gaps only while no bout has been called', () => {
    const rows = [4, 1, 2].map((bout_order) => ({ bout_order, status: 'scheduled' }) as RunningOrderRow);
    expect(orderNumbers(rows)).toEqual([1, 2, 3]);
    expect(orderNumbers([{ ...rows[1], status: 'final' }, rows[0], rows[2]])).toEqual([1, 2, 4]);
  });

  it('finds athletes by name or gym', () => {
    const all = [athlete('Sam', { gym: 'Gym A' }), athlete('Jo')];
    expect(searchAthletes(all, ' gym a').map((a) => a.display_name)).toEqual(['Sam']);
    expect(searchAthletes(all, 'JO').map((a) => a.display_name)).toEqual(['Jo']);
    expect(searchAthletes(all, '')).toHaveLength(2);
  });

  it('labels athletes with gym and consent', () => {
    expect(athleteLabel(athlete('Sam', { gym: 'Gym A' }))).toBe('Sam (Gym A)');
    expect(athleteLabel(athlete('Sam', { consent_publish: false }))).toBe('Sam (no gym) · hidden from public');
  });

  it('formats the local date', () => {
    expect(localDate(new Date(2027, 0, 9, 23, 30))).toBe('2027-01-09');
  });
});
