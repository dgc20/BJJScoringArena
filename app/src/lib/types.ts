// Shapes of the rows the public page reads. They mirror the database view
// card_running_order and the card/venue tables (see supabase/migrations).

export type CardStatus = 'draft' | 'published' | 'live' | 'closed';
export type BoutStatus = 'scheduled' | 'on_deck' | 'live' | 'final' | 'cancelled';
export type ResultMethod = 'submission' | 'draw' | 'dq' | 'forfeit' | 'injury' | 'no_decision' | 'ref_decision';
/** What the bout format calls for next. Decided by bout_outcome() in the database. */
export type NextStep = 'round' | 'overtime' | 'ref_decision' | 'done';

/** A submission that won a round. A round without one is a drawn round. */
export interface RoundFinish {
  period_no: number;
  winner_id: string;
  sub_name: string;
  time_s: number;
}

export interface Venue {
  venue_id: string;
  name: string;
  address: string | null;
  map_url: string | null;
}

export interface Card {
  card_id: string;
  title: string;
  event_date: string; // YYYY-MM-DD
  status: CardStatus;
  venue: Venue | null;
}

export interface RunningOrderRow {
  bout_id: string;
  card_id: string;
  bout_order: number;
  is_main_event: boolean;
  status: BoutStatus;
  est_start: string | null;
  weight_lb: number | null;
  belt_a: string | null;
  belt_b: string | null;
  regulation_periods: number;
  round_length_s: number;
  ot_length_s: number | null;
  athlete_a: string;
  athlete_a_name: string | null; // null = athlete hasn't consented to publishing
  athlete_a_gym: string | null;
  athlete_b: string;
  athlete_b_name: string | null;
  athlete_b_gym: string | null;
  current_period: number | null;
  period_started_at: string | null;
  period_ended_at: string | null;
  first_started_at: string | null;
  last_ended_at: string | null;
  method: ResultMethod | null;
  winner_id: string | null;
  sub_name: string | null;
  sub_period: number | null;
  sub_time_s: number | null;
  period_paused_at: string | null; // set while the clock is stopped
  period_paused_s: number; // finished pauses in the current period
  is_championship: boolean;
  wins_a: number; // regulation rounds won
  wins_b: number;
  next_step: NextStep;
  rounds: RoundFinish[];
}

/** An athlete as the card builder lists them. */
export interface AthleteOption {
  athlete_id: string;
  display_name: string;
  consent_publish: boolean;
  gym: string | null; // current gym
}
