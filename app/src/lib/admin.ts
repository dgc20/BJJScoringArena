// Reads and writes for the admin screens. Plain table access: the admin_all
// policies allow it for admins only, and the triggers enforce the league rules.

import { supabase } from './supabase';
import type { AthleteOption, Card, CardStatus, Venue } from './types';

const db = () => {
  if (!supabase) throw new Error('Not connected to a database.');
  return supabase;
};

export async function listAllCards(): Promise<Card[]> {
  const { data, error } = await db()
    .from('card')
    .select('card_id, title, event_date, status, venue:venue_id (venue_id, name, address, map_url)')
    .order('event_date', { ascending: false });
  if (error) throw error;
  return data as unknown as Card[];
}

export async function listVenues(): Promise<Venue[]> {
  const { data, error } = await db().from('venue').select('venue_id, name, address, map_url').order('name');
  if (error) throw error;
  return data;
}

export async function createVenue(name: string, address: string): Promise<string> {
  const { data, error } = await db()
    .from('venue')
    .insert({ name, address: address || null })
    .select('venue_id')
    .single();
  if (error) throw error;
  return data.venue_id;
}

/** New cards are drafts (the column default), so the public can't see them yet. */
export async function createCard(card: { title: string; event_date: string; venue_id: string }): Promise<string> {
  const { data, error } = await db().from('card').insert(card).select('card_id').single();
  if (error) throw error;
  return data.card_id;
}

/** `from` guards against a stale screen, e.g. unpublishing a card that has since gone live. */
export async function setCardStatus(cardId: string, from: CardStatus, to: CardStatus): Promise<void> {
  const { data, error } = await db()
    .from('card')
    .update({ status: to })
    .eq('card_id', cardId)
    .eq('status', from)
    .select('card_id');
  if (error) throw error;
  // RLS and the status guard don't raise, they just match zero rows.
  if (data.length === 0) throw new Error('Nothing changed. Reload the page and try again.');
}

export async function listAthletes(): Promise<AthleteOption[]> {
  const { data, error } = await db()
    .from('athlete')
    .select('athlete_id, display_name, consent_publish, athlete_affiliation (valid_to, gym (name))')
    .order('display_name');
  if (error) throw error;
  const rows = data as unknown as {
    athlete_id: string;
    display_name: string;
    consent_publish: boolean;
    athlete_affiliation: { valid_to: string | null; gym: { name: string } }[];
  }[];
  return rows.map((a) => ({
    athlete_id: a.athlete_id,
    display_name: a.display_name,
    consent_publish: a.consent_publish,
    gym: a.athlete_affiliation.find((x) => x.valid_to === null)?.gym.name ?? null,
  }));
}

export async function listGyms(): Promise<{ gym_id: string; name: string }[]> {
  const { data, error } = await db().from('gym').select('gym_id, name').order('name');
  if (error) throw error;
  return data;
}

async function findOrCreateGym(name: string): Promise<string> {
  const match = (await listGyms()).find((g) => g.name.toLowerCase() === name.toLowerCase());
  if (match) return match.gym_id;
  const { data, error } = await db().from('gym').insert({ name }).select('gym_id').single();
  if (error) throw error;
  return data.gym_id;
}

export async function createAthlete(a: { name: string; gym: string; consent: boolean; today: string }): Promise<string> {
  // Gym first: if it fails, no athlete is left behind to be added twice.
  const gymId = a.gym ? await findOrCreateGym(a.gym) : null;
  const { data, error } = await db()
    .from('athlete')
    .insert({ display_name: a.name, consent_publish: a.consent })
    .select('athlete_id')
    .single();
  if (error) throw error;
  if (gymId) {
    const { error: gymError } = await db()
      .from('athlete_affiliation')
      .insert({ athlete_id: data.athlete_id, gym_id: gymId, valid_from: a.today });
    if (gymError) throw new Error(`${a.name} was saved, but without a gym: ${gymError.message}`);
  }
  return data.athlete_id;
}

/** Runs a database function. An error without a code means the request never got an answer. */
async function rpc(fn: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await db().rpc(fn, args);
  if (error && !error.code) throw new Error('No answer from the server, so this may not have saved. Check your connection, then try again.');
  if (error) throw error;
}

/** Name, gym and consent in one step. An empty gym means no current gym. */
export async function updateAthlete(athleteId: string, a: { name: string; gym: string; consent: boolean; today: string }): Promise<void> {
  await rpc('admin_update_athlete', {
    p_athlete: athleteId,
    p_name: a.name,
    p_consent: a.consent,
    p_gym: a.gym,
    p_today: a.today,
  });
}

/** `boutIds` is every bout on the card, in the new order. */
export async function reorderBouts(cardId: string, boutIds: string[]): Promise<void> {
  await rpc('admin_reorder_bouts', { p_card: cardId, p_bouts: boutIds });
}

export interface NewBout {
  card_id: string;
  bout_order: number;
  athlete_a: string;
  belt_a: string | null;
  athlete_b: string;
  belt_b: string | null;
  weight_lb: number | null;
  round_length_s: number;
  is_main_event: boolean;
  is_championship: boolean;
}

export async function createBout(bout: NewBout): Promise<void> {
  const { error } = await db().from('bout').insert(bout);
  if (error) throw error;
}

/** Only bouts that haven't started; anything later has history worth keeping. */
export async function removeBout(boutId: string): Promise<void> {
  const { data, error } = await db()
    .from('bout')
    .delete()
    .eq('bout_id', boutId)
    .eq('status', 'scheduled')
    .select('bout_id');
  if (error) throw error;
  if (data.length === 0) throw new Error('This bout has already started or was removed. Reload the page.');
}
