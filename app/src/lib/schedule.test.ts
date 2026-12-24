import { describe, expect, it } from 'vitest';
import {
  averageBoutSeconds,
  boutsAhead,
  endOfRoundOutcome,
  estimateStarts,
  formatClock,
  periodElapsedSeconds,
  periodLabel,
  periodLength,
  periodState,
  resultLine,
  roundLines,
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
    period_paused_at: null,
    period_paused_s: 0,
    is_championship: false,
    wins_a: 0,
    wins_b: 0,
    next_step: 'round',
    rounds: [],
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
    expect(periodLabel(4, 3)).toBe('OT');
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

describe('match clock', () => {
  const now = new Date('2027-01-10T19:02:00Z');
  const live = { status: 'live', current_period: 1, period_started_at: '2027-01-10T19:00:00Z' } as const;

  it('runs from the start of the period', () => {
    expect(periodElapsedSeconds(bout(1, live), now)).toBe(120);
  });

  it('is null before the first period', () => {
    expect(periodElapsedSeconds(bout(1), now)).toBeNull();
  });

  it('stands still while paused', () => {
    const row = bout(1, { ...live, period_paused_at: '2027-01-10T19:01:00Z' });
    expect(periodElapsedSeconds(row, now)).toBe(60);
    expect(periodElapsedSeconds(row, new Date('2027-01-10T19:30:00Z'))).toBe(60);
  });

  it('leaves out finished pauses, also during a later pause', () => {
    expect(periodElapsedSeconds(bout(1, { ...live, period_paused_s: 40 }), now)).toBe(80);
    const again = bout(1, { ...live, period_paused_s: 40, period_paused_at: '2027-01-10T19:01:30Z' });
    expect(periodElapsedSeconds(again, now)).toBe(50);
  });

  it('stays between zero and the period length', () => {
    expect(periodElapsedSeconds(bout(1, live), new Date('2027-01-10T18:59:59Z'))).toBe(0);
    expect(periodElapsedSeconds(bout(1, live), new Date('2027-01-10T20:00:00Z'))).toBe(300);
  });
});

describe('rounds', () => {
  const armbar = { period_no: 1, winner_id: 'a1', sub_name: 'armbar', time_s: 107 };

  it('puts the round score in front of a win, but not of an overtime win', () => {
    const win = { method: 'submission', sub_name: 'armbar', sub_period: 3, sub_time_s: 107 } as const;
    expect(resultLine(bout(1, { ...win, wins_a: 1, wins_b: 2 }))).toBe('2–1 · Armbar · R3 1:47');
    expect(resultLine(bout(1, { ...win, wins_a: 1, wins_b: 1, sub_period: 4 }))).toBe('Armbar · OT 1:47');
    expect(resultLine(bout(1, { method: 'no_decision' }))).toBe('No decision');
    expect(resultLine(bout(1, { method: 'ref_decision' }))).toBe('Referee decision');
  });

  it('lists finished rounds only', () => {
    const at = '2027-01-10T19:05:00Z';
    expect(roundLines(bout(1, { current_period: 3, rounds: [armbar] }))).toEqual(['R1 A · armbar 1:47', 'R2 draw']);
    expect(roundLines(bout(1, { current_period: 2, period_ended_at: at }))).toEqual(['R1 draw', 'R2 draw']);
    expect(roundLines(bout(1, { current_period: 2, period_ended_at: at, method: 'dq' }))).toEqual(['R1 draw']);
  });

  it('lists rounds of an imported bout, which has no clock history', () => {
    expect(roundLines(bout(1, { rounds: [{ ...armbar, period_no: 2 }] }))).toEqual(['R1 draw', 'R2 A · armbar 1:47']);
    expect(roundLines(bout(1, { method: 'draw' }))).toEqual([]);
  });

  it('says what an empty last round leads to', () => {
    const end = (over: Partial<RunningOrderRow>) => endOfRoundOutcome(bout(1, { current_period: 3, ...over }));
    expect(end({ current_period: 2 })).toBeNull();
    expect(end({})).toMatch(/draw/);
    expect(end({ is_championship: true })).toMatch(/overtime/);
    expect(end({ wins_a: 1, wins_b: 1 })).toMatch(/overtime/);
    expect(end({ wins_b: 1, is_championship: true })).toBe('B wins the bout 1–0.');
    expect(end({ current_period: 4 })).toMatch(/no decision/);
    expect(end({ current_period: 4, is_championship: true })).toMatch(/referee/);
  });
});

describe('period state', () => {
  const started = { current_period: 1, period_started_at: '2027-01-10T19:00:00Z' };
  const at = '2027-01-10T19:01:00Z';

  it('goes ready, running, paused, break', () => {
    expect(periodState(bout(1))).toBe('ready');
    expect(periodState(bout(1, started))).toBe('running');
    expect(periodState(bout(1, { ...started, period_paused_at: at }))).toBe('paused');
    expect(periodState(bout(1, { ...started, period_ended_at: at }))).toBe('break');
  });

  it('uses the overtime length after regulation', () => {
    expect(periodLength(bout(1, { ot_length_s: 120 }), 3)).toBe(300);
    expect(periodLength(bout(1, { ot_length_s: 120 }), 4)).toBe(120);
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
