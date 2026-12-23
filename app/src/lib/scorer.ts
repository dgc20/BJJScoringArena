// Fight-night actions. Each is one database function that checks the caller's
// role and the order of play, so a double tap or a stale screen gets a
// "rule: ..." message instead of corrupting the clock.

import { supabase } from './supabase';

async function call(fn: string, boutId: string): Promise<void> {
  if (!supabase) throw new Error('Not connected to a database.');
  const { error } = await supabase.rpc(fn, { p_bout: boutId });
  // Errors from the database have a code; without one, the request never got an answer.
  if (error && !error.code) throw new Error('No answer from the server. Check your connection, look at the clock, then try again.');
  if (error) throw error;
}

export const callOnDeck = (boutId: string) => call('scorer_call_on_deck', boutId);
export const startPeriod = (boutId: string) => call('scorer_start_period', boutId);
export const pausePeriod = (boutId: string) => call('scorer_pause_period', boutId);
export const resumePeriod = (boutId: string) => call('scorer_resume_period', boutId);
export const endPeriod = (boutId: string) => call('scorer_end_period', boutId);
