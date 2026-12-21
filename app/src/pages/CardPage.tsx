import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCard, getRunningOrder, subscribeToCard } from '../lib/api';
import { boutsAhead, displayName, estimateStarts } from '../lib/schedule';
import type { Card, RunningOrderRow } from '../lib/types';
import { BoutCard } from '../components/BoutCard';
import { formatDate } from './CardList';

function aheadText(n: number): string {
  if (n === 0) return ', you’re next';
  return `, ${n} bout${n === 1 ? '' : 's'} ahead of you`;
}

export function CardPage() {
  const { cardId = '' } = useParams();
  const [card, setCard] = useState<Card | null | undefined>(undefined);
  const [rows, setRows] = useState<RunningOrderRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [query, setQuery] = useState('');

  const refresh = useCallback(() => {
    Promise.all([getCard(cardId), getRunningOrder(cardId)])
      .then(([c, r]) => {
        setCard(c);
        setRows(r);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [cardId]);

  // Initial load + live updates.
  useEffect(() => {
    refresh();
    return subscribeToCard(cardId, refresh);
  }, [cardId, refresh]);

  // Tick once a second for the live clock and estimates.
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const estimates = useMemo(() => estimateStarts(rows, now), [rows, now]);

  // "Find me": match on athlete name, case-insensitive.
  const match = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return null;
    return (
      rows.find((r) =>
        [r.athlete_a_name, r.athlete_b_name].some((n) => n?.toLowerCase().includes(q)),
      ) ?? null
    );
  }, [query, rows]);

  useEffect(() => {
    if (match) document.getElementById(`bout-${match.bout_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [match]);

  if (card === undefined && !error) return <main className="page"><p className="muted">Loading…</p></main>;
  if (card === null) {
    return (
      <main className="page">
        <p>This card isn't published.</p>
        <Link to="/">All cards</Link>
      </main>
    );
  }

  return (
    <main className="page">
      <Link to="/" className="back">← All cards</Link>

      {card && (
        <header className="page-header">
          <h1>{card.title}</h1>
          <p className="muted">{formatDate(card.event_date)}</p>
          {card.venue && (
            <p className="venue">
              <strong>{card.venue.name}</strong>
              {card.venue.address && <> · {card.venue.address}</>}
              {(card.venue.map_url || card.venue.address) && (
                <>
                  {' · '}
                  <a
                    href={card.venue.map_url ?? `https://maps.google.com/?q=${encodeURIComponent(card.venue.address!)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Map
                  </a>
                </>
              )}
            </p>
          )}
        </header>
      )}

      {error && <p className="error">Connection problem, retrying: {error}</p>}

      <div className="find-me">
        <input
          type="search"
          placeholder="Find your bout: type your name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Find your bout by name"
        />
        {match && (
          <p className="find-result">
            {displayName(match.athlete_a_name)} vs {displayName(match.athlete_b_name)}: bout {match.bout_order}
            {match.status === 'scheduled' || match.status === 'on_deck'
              ? aheadText(boutsAhead(rows, match.bout_id))
              : match.status === 'live'
                ? ', live now'
                : ''}
          </p>
        )}
        {query.trim().length >= 2 && !match && <p className="muted">No bout found for “{query}”.</p>}
      </div>

      <ol className="bouts">
        {rows.map((r) => (
          <BoutCard
            key={r.bout_id}
            row={r}
            now={now}
            estimate={estimates.get(r.bout_id) ?? null}
            highlighted={match?.bout_id === r.bout_id}
          />
        ))}
      </ol>
      {rows.length === 0 && card && <p className="muted">No bouts on this card yet.</p>}
    </main>
  );
}
