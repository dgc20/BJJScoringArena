// Server time in the browser. The match clock starts from a server timestamp,
// so counting with the phone's own clock would show the phone's error too.

import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface TimeSample {
  sentAt: number; // phone clock, ms
  receivedAt: number; // phone clock, ms
  serverAt: number; // server clock, ms
}

/**
 * Milliseconds to add to the phone's clock to get server time. Assumes the
 * answer took as long as the question, so the quickest round trip is the most exact.
 */
export function clockOffset(samples: TimeSample[]): number {
  const best = samples.reduce((a, b) => (b.receivedAt - b.sentAt < a.receivedAt - a.sentAt ? b : a));
  return best.serverAt - (best.sentAt + best.receivedAt) / 2;
}

async function measureOffset(): Promise<number> {
  const samples: TimeSample[] = [];
  for (let i = 0; i < 3; i++) {
    const sentAt = Date.now();
    const { data, error } = await supabase!.rpc('server_time');
    if (error) throw error;
    samples.push({ sentAt, receivedAt: Date.now(), serverAt: Date.parse(data as string) });
  }
  return clockOffset(samples);
}

/**
 * Current server time, refreshed every `tickMs`. Measures again whenever the
 * page comes back to the front, since a phone can correct its clock while asleep.
 * `read` gives the exact time right now, for capturing a tap between two ticks.
 * `synced` is false until the first measurement works; the phone's time is used until then.
 */
export function useServerNow(tickMs: number): { now: Date; synced: boolean; read: () => Date } {
  const [offset, setOffset] = useState<number | null>(null);
  const [local, setLocal] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setLocal(Date.now()), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);

  useEffect(() => {
    if (!supabase) return;
    const measure = () => {
      // On failure keep the last offset: an old one beats none.
      if (document.visibilityState === 'visible') measureOffset().then(setOffset, () => {});
    };
    measure();
    document.addEventListener('visibilitychange', measure);
    window.addEventListener('online', measure);
    return () => {
      document.removeEventListener('visibilitychange', measure);
      window.removeEventListener('online', measure);
    };
  }, []);

  return {
    now: new Date(local + (offset ?? 0)),
    synced: offset !== null,
    read: () => new Date(Date.now() + (offset ?? 0)),
  };
}
