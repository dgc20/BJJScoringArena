import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listCards } from '../lib/api';
import type { Card } from '../lib/types';

const STATUS_LABEL: Record<Card['status'], string> = {
  draft: 'Draft',
  published: 'Upcoming',
  live: 'Live now',
  closed: 'Results',
};

export function CardList() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listCards().then(setCards).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <main className="page">
      <header className="page-header">
        <h1>BJJ Scoring Arena</h1>
        <p className="muted">Running order and results</p>
      </header>

      {error && <p className="error">Couldn't load cards: {error}</p>}
      {!cards && !error && <p className="muted">Loading…</p>}
      {cards?.length === 0 && <p className="muted">No cards published yet.</p>}

      <ul className="card-list">
        {cards?.map((c) => (
          <li key={c.card_id}>
            <Link to={`/card/${c.card_id}`} className="card-link">
              <span className={`pill pill-${c.status}`}>{STATUS_LABEL[c.status]}</span>
              <span className="card-title">{c.title}</span>
              <span className="muted">
                {formatDate(c.event_date)}
                {c.venue ? ` · ${c.venue.name}` : ''}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <p className="staff-link"><Link to="/admin">Staff login</Link></p>
    </main>
  );
}

export function formatDate(isoDate: string): string {
  // event_date is a plain date; parse at noon so time zones can't shift the day.
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
