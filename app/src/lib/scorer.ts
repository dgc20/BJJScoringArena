// Fight-night actions. Each is one database function that checks the caller's
// role and the order of play, so a double tap or a stale screen gets a
// "rule: ..." message instead of corrupting the clock.

import type { ResultDraft } from './result';
import { supabase } from './supabase';

async function call(fn: string, boutId: string): Promise<void> {
  if (!supabase) throw new Error('Not connected to a database.');
  const { error } = await supabase.rpc(fn, { p_bout: boutId });
  check(error);
}

/** Errors from the database have a code; without one, the request never got an answer. */
function check(error: { code?: string; message: string } | null): void {
  if (error && !error.code) throw new Error('No answer from the server. Check your connection, look at the clock, then try again.');
  if (error) throw error;
}

export const callOnDeck = (boutId: string) => call('scorer_call_on_deck', boutId);
export const startPeriod = (boutId: string) => call('scorer_start_period', boutId);
export const pausePeriod = (boutId: string) => call('scorer_pause_period', boutId);
export const resumePeriod = (boutId: string) => call('scorer_resume_period', boutId);
export const endPeriod = (boutId: string) => call('scorer_end_period', boutId);

export interface SubType {
  sub_type_id: number;
  family: string;
  name: string;
}

export async function listSubTypes(): Promise<SubType[]> {
  if (!supabase) throw new Error('Not connected to a database.');
  const { data, error } = await supabase.from('sub_type').select('sub_type_id, family, name').order('sub_type_id');
  check(error);
  return data ?? [];
}

/**
 * Saves a submission (which wins the round) or a result that ends the bout:
 * DQ, forfeit, injury or referee decision. Signed with the scorer's own id. The
 * database ends the round and, once the rounds decide it, the bout. It accepts
 * one submission per round and one result per bout, so trying again after a
 * lost answer can't record anything twice.
 */
export async function saveDraft(boutId: string, d: ResultDraft): Promise<void> {
  if (!supabase) throw new Error('Not connected to a database.');
  const { data } = await supabase.auth.getSession();
  const signed = { bout_id: boutId, source: 'live', entered_by: data.session?.user.id, winner_id: d.winner_id };
  const { error } =
    d.method === 'submission'
      ? await supabase.from('round_finish').insert({ ...signed, period_no: d.period_no, sub_type_id: d.sub_type_id, time_s: d.time_s })
      : await supabase.from('bout_result').insert({ ...signed, method: d.method });
  check(error);
}
