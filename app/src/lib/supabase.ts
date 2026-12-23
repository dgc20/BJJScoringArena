// The one Supabase client, shared by the public pages and the admin screens.
// Null when the env vars aren't set: public pages then use demo data and the
// admin screens say they need a database.
// The anon key is safe in the browser: row-level security decides what it can read.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isDemo = !url || !anonKey;

// PKCE puts the login code in ?code=... instead of the #hash, which the
// HashRouter already uses for page addresses.
export const supabase: SupabaseClient | null = isDemo
  ? null
  : createClient(url!, anonKey!, { auth: { flowType: 'pkce' } });
