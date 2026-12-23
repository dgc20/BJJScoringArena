// Who is signed in, and what their role is. The role only decides which screens
// to show; the database checks it again on every read and write.

import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type StaffRole = 'admin' | 'scorer';

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'error'; message: string }
  | { status: 'signed_in'; email: string; role: StaffRole | null };

export function useAuth(): AuthState {
  const [user, setUser] = useState<{ id: string; email: string } | null | undefined>(undefined);
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    if (!supabase) return;
    // Fires once on load (after any login link is handled) and on every change.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session ? { id: session.user.id, email: session.user.email ?? '' } : null;
      // Same user (e.g. a token refresh): keep the object so the role isn't refetched.
      setUser((prev) => (prev && next && prev.id === next.id ? prev : next));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || user === undefined) return;
    if (user === null) {
      setState({ status: 'signed_out' });
      return;
    }
    let stale = false;
    setState({ status: 'loading' });
    void supabase
      .from('staff')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (stale) return;
        if (error) setState({ status: 'error', message: error.message });
        else setState({ status: 'signed_in', email: user.email, role: (data?.role as StaffRole) ?? null });
      });
    return () => {
      stale = true;
    };
  }, [user]);

  return state;
}

/** Signs in with the password an admin set for this person in Supabase. */
export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase!.auth.signInWithPassword({ email, password });
  // Supabase doesn't say which of the two is wrong, so strangers can't find out who has an account.
  if (error?.code === 'invalid_credentials') throw new Error('Wrong email or password, or this email has no staff account.');
  if (error) throw error;
}

/** Emails a login link. Only works for people an admin has already added. */
export async function sendLoginLink(email: string): Promise<void> {
  const { error } = await supabase!.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      // Come back to the page they were opening, e.g. the scorer console.
      emailRedirectTo: `${window.location.origin}${import.meta.env.BASE_URL}${window.location.hash}`,
    },
  });
  if (error?.code === 'otp_disabled') throw new Error('This email has no staff account. Ask an admin to add you.');
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  await supabase!.auth.signOut();
}
