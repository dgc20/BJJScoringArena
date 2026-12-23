// Sample data shown when the app isn't connected to Supabase yet.
// Times are relative to when the page loaded, so the live bout's clock runs.

import type { Card, RunningOrderRow } from './types';

const loadedAt = Date.now();
const ago = (minutes: number) => new Date(loadedAt - minutes * 60_000).toISOString();

const venue = {
  venue_id: 'demo-venue',
  name: 'Demo Venue',
  address: '123 Example St, Pittsburgh, PA',
  map_url: null,
};

export function demoCards(): Card[] {
  return [
    { card_id: 'demo', title: 'Demo Card (sample data)', event_date: new Date(loadedAt).toISOString().slice(0, 10), status: 'live', venue },
  ];
}

const base = {
  card_id: 'demo',
  est_start: null,
  weight_lb: null,
  regulation_periods: 3,
  round_length_s: 300,
  ot_length_s: 300,
  period_ended_at: null,
  last_ended_at: null,
  method: null,
  winner_id: null,
  sub_name: null,
  sub_period: null,
  sub_time_s: null,
  current_period: null,
  period_started_at: null,
  first_started_at: null,
  is_main_event: false,
  period_paused_at: null,
  period_paused_s: 0,
  is_championship: false,
  wins_a: 0,
  wins_b: 0,
  next_step: 'round',
} as const;

export function demoRunningOrder(cardId: string): RunningOrderRow[] {
  if (cardId !== 'demo') return [];
  return [
    {
      ...base, wins_a: 2, next_step: 'done', bout_id: 'd1', bout_order: 1, status: 'final', belt_a: 'blue', belt_b: 'blue',
      athlete_a: 'p1', athlete_a_name: 'Sam Rivera', athlete_a_gym: 'Steel City BJJ',
      athlete_b: 'p2', athlete_b_name: 'Jordan Lee', athlete_b_gym: 'Three Rivers Grappling',
      current_period: 2, period_started_at: ago(34), period_ended_at: ago(32),
      first_started_at: ago(40), last_ended_at: ago(32),
      method: 'submission', winner_id: 'p1', sub_name: 'rear naked choke', sub_period: 2, sub_time_s: 107,
      rounds: [
        { period_no: 1, winner_id: 'p1', sub_name: 'armbar', time_s: 251 },
        { period_no: 2, winner_id: 'p1', sub_name: 'rear naked choke', time_s: 107 },
      ],
    },
    {
      ...base, next_step: 'done', bout_id: 'd2', bout_order: 2, status: 'final', belt_a: 'purple', belt_b: 'purple',
      athlete_a: 'p3', athlete_a_name: 'Alex Kim', athlete_a_gym: 'North Shore MMA',
      athlete_b: 'p4', athlete_b_name: null, athlete_b_gym: null,
      current_period: 3, period_started_at: ago(17), period_ended_at: ago(12),
      first_started_at: ago(29), last_ended_at: ago(12),
      method: 'submission', winner_id: 'p4', sub_name: 'inside heel hook', sub_period: 1, sub_time_s: 184,
      wins_b: 1, rounds: [{ period_no: 1, winner_id: 'p4', sub_name: 'inside heel hook', time_s: 184 }],
    },
    {
      ...base, bout_id: 'd3', bout_order: 3, status: 'live', belt_a: 'brown', belt_b: 'brown',
      athlete_a: 'p5', athlete_a_name: 'Chris Novak', athlete_a_gym: 'Steel City BJJ',
      athlete_b: 'p6', athlete_b_name: 'Taylor Brooks', athlete_b_gym: 'Mon Valley Jiu-Jitsu',
      current_period: 2, period_started_at: ago(1.3), first_started_at: ago(7.5),
      wins_a: 1, rounds: [{ period_no: 1, winner_id: 'p5', sub_name: 'kimura', time_s: 212 }],
    },
    {
      ...base, rounds: [], bout_id: 'd4', bout_order: 4, status: 'on_deck', belt_a: 'black', belt_b: 'brown',
      athlete_a: 'p7', athlete_a_name: 'Morgan Diaz', athlete_a_gym: 'Three Rivers Grappling',
      athlete_b: 'p8', athlete_b_name: 'Riley Park', athlete_b_gym: 'North Shore MMA',
    },
    {
      ...base, rounds: [], bout_id: 'd5', bout_order: 5, status: 'scheduled', is_main_event: true, is_championship: true, belt_a: 'black', belt_b: 'black',
      athlete_a: 'p9', athlete_a_name: 'Jamie Walsh', athlete_a_gym: 'Mon Valley Jiu-Jitsu',
      athlete_b: 'p10', athlete_b_name: 'Casey Moore', athlete_b_gym: 'Steel City BJJ',
    },
  ];
}
