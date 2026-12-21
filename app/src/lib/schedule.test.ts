import { describe, expect, it } from 'vitest';
import {
  averageBoutSeconds,
  boutsAhead,
  estimateStarts,
  formatClock,
  periodLabel,
  resultLine,
  winnerSide,
} from './schedule';
import type { RunningOrderRow } from './types';

function bout(order: number, over: Partial<RunningOrderRow> = {}): RunningOrderRow {
  return {
    bout_id: `b${order}`,
    card_id: 'c1',
    bout_order: order,
    is_main_event: false,
    status: 'scheduled',
    est_start: null,
    weight_lb: null,
    belt_a: null,
    belt_b: null,
    regulation_periods: 3,
    round_length_s: 300,
    ot_length_s: null,
    athlete_a: `a${order}`,
    athlete_a_name: 'A',
    athlete_a_gym: null,
    athlete_b: `x${order}`,
    athlete_b_name: 'B',
    athlete_b_gym: null,
    current_period: null,
    period_started_at: null,
    period_ended_at: null,
    first_started_at: null,
    last_ended_at: null,
    method: null,
    winner_id: null,
    sub_name: null,
    sub_period: null,
    sub_time_s: null,
    ...over,
  };
}

describe('labels', () => {
  it('formats the clock', () => {
    expect(formatClock(107)).toBe('1:47');
    expect(formatClock(5)).toBe('0:05');
  });

  it('labels regulation and overtime periods', () => {
    expect(periodLabel(2, 3)).toBe('R2');
    expect(periodLabel(4, 3)).toBe('OT1');
  });

  it('writes a submission result line', () => {
    const row = bout(1, { method: 'submission', sub_name: 'rear naked choke', sub_period: 2, sub_time_s: 107 });
    expect(resultLine(row)).toBe('Rear naked choke · R2 1:47');
  });

  it('writes other results and finds the winner', () => {
    expect(resultLine(bout(1, { method: 'draw' }))).toBe('Draw');
    expect(resultLine(bout(1))).toBeNull();
    expect(winnerSide(bout(1, { winner_id: 'x1' }))).toBe('b');
  });
});

describe('schedule estimate', () => {
  const now = new Date('2027-01-10T19:00:00Z');

  it('uses full regulation length when nothing has finished', () => {
    expect(averageBoutSeconds([bout(1), bout(2)])).toBe(900);
  });

  it('averages real durations of finished bouts', () => {
    const rows = [
      bout(1, { status: 'final', first_started_at: '2027-01-10T18:00:00Z', last_ended_at: '2027-01-10T18:04:00Z' }),
      bout(2, { status: 'final', first_started_at: '2027-01-10T18:10:00Z', last_ended_at: '2027-01-10T18:16:00Z' }),
    ];
    expect(averageBoutSeconds(rows)).toBe(300); // 4 min and 6 min
  });

  it('chains from the scheduled start before the card begins', () => {
    const rows = [bout(1, { est_start: '2027-01-10T19:30:00Z' }), bout(2)];
    const est = estimateStarts(rows, now);
    expect(est.get('b1')?.toISOString()).toBe('2027-01-10T19:30:00.000Z');
    // 900s regulation + 120s changeover = 17 min later
    expect(est.get('b2')?.toISOString()).toBe('2027-01-10T19:47:00.000Z');
  });

  it('chains from the last finished bout', () => {
    const rows = [
      bout(1, { status: 'final', first_started_at: '2027-01-10T18:50:00Z', last_ended_at: '2027-01-10T18:55:00Z' }),
      bout(2),
    ];
    const est = estimateStarts(rows, new Date('2027-01-10T18:56:00Z'));
    expect(est.get('b2')?.toISOString()).toBe('2027-01-10T18:57:00.000Z'); // end + 2 min
  });

  it('never estimates a time in the past', () => {
    const rows = [bout(1, { est_start: '2027-01-10T18:00:00Z' })];
    expect(estimateStarts(rows, now).get('b1')?.toISOString()).toBe(now.toISOString());
  });

  it('gives no estimate when there is no schedule and nothing has started', () => {
    expect(estimateStarts([bout(1)], now).get('b1')).toBeNull();
  });

  it('counts bouts still ahead', () => {
    const rows = [bout(1, { status: 'final' }), bout(2, { status: 'live' }), bout(3), bout(4)];
    expect(boutsAhead(rows, 'b4')).toBe(2);
  });
});
