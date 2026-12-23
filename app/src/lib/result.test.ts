import { describe, expect, it } from 'vitest';
import { describeDraft, draftAt, draftProblem, resultColumns, type ResultDraft } from './result';
import type { RunningOrderRow } from './types';

const row = {
  athlete_a: 'a', athlete_a_name: 'Ann', athlete_b: 'b', athlete_b_name: 'Bea',
  regulation_periods: 3, round_length_s: 300, ot_length_s: null,
  current_period: 2, period_started_at: '2027-01-10T19:00:00Z', period_ended_at: null,
  period_paused_at: null, period_paused_s: 0,
} as RunningOrderRow;
const sub: ResultDraft = { method: 'submission', winner_id: 'a', sub_type_id: 1, sub_period: 2, sub_time_s: 107 };

describe('draftAt', () => {
  it('captures the round and whole seconds, without pauses', () => {
    const d = draftAt({ ...row, period_paused_s: 10 }, new Date('2027-01-10T19:01:57.900Z'), 'submission');
    expect([d.sub_period, d.sub_time_s]).toEqual([2, 107]);
  });

  it('uses the full round once the round has ended', () => {
    const d = draftAt({ ...row, period_ended_at: '2027-01-10T19:05:03Z' }, new Date('2027-01-10T19:06:00Z'), null);
    expect(d.sub_time_s).toBe(300);
  });
});

describe('draftProblem', () => {
  it('accepts complete results', () => {
    expect(draftProblem(sub, row)).toBeNull();
    expect(draftProblem({ ...sub, method: 'draw', winner_id: null }, row)).toBeNull();
    expect(draftProblem({ ...sub, method: 'dq', sub_type_id: null }, row)).toBeNull();
  });

  it('names what is missing', () => {
    expect(draftProblem({ ...sub, method: null }, row)).toMatch(/how/);
    expect(draftProblem({ ...sub, winner_id: null }, row)).toMatch(/winner/);
    expect(draftProblem({ ...sub, sub_type_id: null }, row)).toMatch(/submission/);
    expect(draftProblem({ ...sub, sub_time_s: 301 }, row)).toMatch(/5:00/);
    expect(draftProblem({ ...sub, sub_time_s: NaN }, row)).toMatch(/time/);
  });
});

describe('saving', () => {
  it('drops fields that do not belong to the method', () => {
    expect(resultColumns({ ...sub, method: 'draw' })).toEqual({
      method: 'draw', winner_id: null, sub_type_id: null, sub_period: null, sub_time_s: null,
    });
    expect(resultColumns({ ...sub, method: 'injury' })).toMatchObject({ winner_id: 'a', sub_type_id: null, sub_time_s: null });
    expect(resultColumns(sub)).toEqual(sub);
  });

  it('describes the result', () => {
    expect(describeDraft(sub, row, 'armbar')).toBe('Ann wins by armbar, R2 1:47');
    expect(describeDraft({ ...sub, method: 'dq', winner_id: 'b' }, row, '')).toBe('Bea wins by DQ');
  });
});
