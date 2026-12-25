import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createCard, createVenue, listAllCards, listVenues } from '../../lib/admin';
import type { Card, Venue } from '../../lib/types';
import { formatDate } from '../CardList';

const NEW_VENUE = 'new';

export function AdminHome() {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([listAllCards(), listVenues()])
      .then(([c, v]) => {
        setCards(c);
        setVenues(v);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <main className="page">
      <Link to="/" className="back">← Public site</Link>
      <header className="page-header"><h1>Cards</h1></header>
      <p><Link to="/admin/athletes">Edit athletes</Link></p>
      {error && <p className="error" role="alert">{error}</p>}
      {!cards && !error && <p className="muted">Loading…</p>}
      {cards && (
        <>
          {cards.length === 0 && <p className="muted">No cards yet. Add the first one below.</p>}
          <ul className="card-list">
            {cards.map((c) => (
              <li key={c.card_id}>
                <Link to={`/admin/card/${c.card_id}`} className="card-link">
                  <span className={`pill pill-${c.status}`}>{c.status}</span>
                  <span className="card-title">{c.title}</span>
                  <span className="muted">{formatDate(c.event_date)}{c.venue ? ` · ${c.venue.name}` : ''}</span>
                </Link>
              </li>
            ))}
          </ul>
          <NewCardForm venues={venues} onVenueAdded={(v) => setVenues((all) => [...all, v])} />
        </>
      )}
    </main>
  );
}

function NewCardForm({ venues, onVenueAdded }: { venues: Venue[]; onVenueAdded: (v: Venue) => void }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [venueId, setVenueId] = useState(venues[0]?.venue_id ?? NEW_VENUE);
  const [venueName, setVenueName] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let id = venueId;
      if (id === NEW_VENUE) {
        const venue = { name: venueName.trim(), address: address.trim() };
        id = await createVenue(venue.name, venue.address);
        // Select it, so a retry after a failed card insert doesn't add it twice.
        onVenueAdded({ venue_id: id, name: venue.name, address: venue.address || null, map_url: null });
        setVenueId(id);
      }
      const cardId = await createCard({ title: title.trim(), event_date: date, venue_id: id });
      navigate(`/admin/card/${cardId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="form panel" onSubmit={submit}>
      <h2>New card</h2>
      <label>Title<input required pattern=".*\S.*" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>
        Venue
        <select value={venueId} onChange={(e) => setVenueId(e.target.value)}>
          {venues.map((v) => <option key={v.venue_id} value={v.venue_id}>{v.name}</option>)}
          <option value={NEW_VENUE}>New venue…</option>
        </select>
      </label>
      {venueId === NEW_VENUE && (
        <>
          <label>Venue name<input required pattern=".*\S.*" value={venueName} onChange={(e) => setVenueName(e.target.value)} /></label>
          <label>Address (optional)<input value={address} onChange={(e) => setAddress(e.target.value)} /></label>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Create draft card'}</button>
    </form>
  );
}
