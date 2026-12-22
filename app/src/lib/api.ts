// Data access for the public pages. Two backends behind one interface:
//   - Supabase, when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set
//   - demo data, when they aren't (so the page can be previewed before the
//     Supabase project exists)
// The anon key is safe in the browser: row-level security decides what it can read.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { demoCards, demoRunningOrder } from './demo';
import type { Card, RunningOrderRow } from './types';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isDemo = !url || !anonKey;

const supabase: SupabaseClient | null = isDemo ? null : createClient(url!, anonKey!);

const CARD_SELECT = 'card_id, title, event_date, status, venue:venue_id (venue_id, name, address, map_url)';

/** Published, live and closed cards, newest first. Drafts are hidden by RLS anyway. */
export async function listCards(): Promise<Card[]> {
  if (!supabase) return demoCards();
  const { data, error } = await supabase
    .from('card')
    .select(CARD_SELECT)
    .neq('status', 'draft')
    .order('event_date', { ascending: false });
  if (error) throw error;
  return data as unknown as Card[];
}

export async function getCard(cardId: string): Promise<Card | null> {
  if (!supabase) return demoCards().find((c) => c.card_id === cardId) ?? null;
  const { data, error } = await supabase.from('card').select(CARD_SELECT).eq('card_id', cardId).maybeSingle();
  if (error) throw error;
  return data as unknown as Card | null;
}

export async function getRunningOrder(cardId: string): Promise<RunningOrderRow[]> {
  if (!supabase) return demoRunningOrder(cardId);
  const { data, error } = await supabase
    .from('card_running_order')
    .select('*')
    .eq('card_id', cardId)
    .order('bout_order');
  if (error) throw error;
  return data as RunningOrderRow[];
}

/**
 * Calls onChange whenever anything on the card changes (bout status, clock, result).
 * Returns an unsubscribe function. The page simply refetches the running order:
 * one small query per change is cheaper than patching rows by hand.
 */
export function subscribeToCard(cardId: string, onChange: () => void): () => void {
  if (!supabase) {
    // Demo: tick so the live clock moves.
    const t = setInterval(onChange, 1000);
    return () => clearInterval(t);
  }
  const channel = supabase
    .channel(`card-${cardId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bout', filter: `card_id=eq.${cardId}` }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'card', filter: `card_id=eq.${cardId}` }, onChange)
    // Periods, pauses and results carry bout_id, not card_id, so listen to all and refetch.
    // RLS still limits these events to rows the viewer may see.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bout_period' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bout_pause' }, onChange)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bout_result' }, onChange)
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
