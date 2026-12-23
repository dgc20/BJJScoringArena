import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listCards } from '../../lib/api';
import type { Card } from '../../lib/types';
import { formatDate } from '../CardList';

/** Cards that can be scored: live ones first, then the published ones. */
export function ScorerHome() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listCards().then(setCards).catch((e: Error) => setError(e.message));
  }, []);

  const open = cards && [...cards.filter((c) => c.status === 'live'), ...cards.filter((c) => c.status === 'published')];

  return (
    <main className="page">
      <Link to="/" className="back">← Public site</Link>
      <header className="page-header"><h1>Score a card</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!open && !error && <p className="muted">Loading…</p>}
      {open?.length === 0 && <p className="muted">No published cards. An admin has to publish one first.</p>}
      <ul className="card-list">
        {open?.map((c) => (
          <li key={c.card_id}>
            <Link to={`/scorer/card/${c.card_id}`} className="card-link">
              <span className={`pill pill-${c.status}`}>{c.status}</span>
              <span className="card-title">{c.title}</span>
              <span className="muted">{formatDate(c.event_date)}{c.venue ? ` · ${c.venue.name}` : ''}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
