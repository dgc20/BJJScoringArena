import { useState, type FormEvent } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { isDemo } from '../lib/supabase';
import { sendLoginLink, signInWithPassword, signOut, useAuth } from '../lib/auth';

/** Wraps every staff page: login form, role check, then the page itself. */
export function StaffGate({ adminOnly = false }: { adminOnly?: boolean }) {
  const auth = useAuth();

  if (isDemo) return <Shell><p>The staff pages need the league database, which isn't connected yet.</p></Shell>;
  if (auth.status === 'loading') return <Shell><p className="muted">Loading…</p></Shell>;
  if (auth.status === 'error') return <Shell><p className="error">Couldn't check your role: {auth.message}</p></Shell>;
  if (auth.status === 'signed_out') return <Shell><LoginForm /></Shell>;

  return (
    <>
      <div className="staff-bar">
        <span>{auth.email}{auth.role && ` · ${auth.role}`}</span>
        <nav>
          {auth.role === 'admin' && <Link to="/admin">Cards</Link>}
          {auth.role && <Link to="/scorer">Scorer</Link>}
        </nav>
        <button type="button" className="link-button" onClick={() => void signOut()}>Sign out</button>
      </div>
      {auth.role === 'admin' || (auth.role && !adminOnly) ? (
        <Outlet context={auth.role} />
      ) : (
        <Shell>
          {auth.role ? <p>Only admins can build cards. <Link to="/scorer">Open the scorer console</Link></p> : <p>This account has no staff role yet.</p>}
        </Shell>
      )}
    </>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="page">
      <Link to="/" className="back">← All cards</Link>
      <header className="page-header"><h1>Staff</h1></header>
      {children}
    </main>
  );
}

/** Explains a login link that didn't work; null when we didn't arrive from one. */
function linkProblem(): string | null {
  const params = new URLSearchParams(window.location.search);
  if (params.has('error')) return `${params.get('error_description') ?? 'That login link did not work'}. Log in with your password, or send yourself a new link.`;
  // A code that is still in the address was never exchanged: the browser that
  // asked for the link holds the other half of it.
  if (params.has('code')) return 'Open the login link in the same browser you requested it from, or log in with your password here.';
  return null;
}

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [byLink, setByLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(linkProblem);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (byLink) {
        await sendLoginLink(email.trim());
        setSent(true);
      } else {
        await signInWithPassword(email.trim(), password); // StaffGate swaps this form for the page
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) return <p role="status">Check {email} for a login link, and open it in this browser.</p>;
  return (
    <form className="form" onSubmit={submit}>
      <label>
        Email
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {!byLink && (
        <label>
          Password
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'One moment…' : byLink ? 'Email me a login link' : 'Log in'}</button>
      <button type="button" className="secondary" onClick={() => { setByLink(!byLink); setError(null); }}>
        {byLink ? 'Use my password instead' : 'Email me a login link instead'}
      </button>
    </form>
  );
}
