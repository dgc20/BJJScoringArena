import { HashRouter, Route, Routes } from 'react-router-dom';
import { isDemo } from './lib/supabase';
import { CardList } from './pages/CardList';
import { CardPage } from './pages/CardPage';
import { AdminCard } from './pages/admin/AdminCard';
import { AdminAthletes } from './pages/admin/AdminAthletes';
import { AdminHome } from './pages/admin/AdminHome';
import { ScorerCard } from './pages/scorer/ScorerCard';
import { ScorerHome } from './pages/scorer/ScorerHome';
import { StaffGate } from './pages/StaffGate';

// A failed login link comes back as ?error=...#error=..., which is no page of
// ours. Send it to the login screen, which explains what went wrong.
if (new URLSearchParams(window.location.search).has('error')) window.location.hash = '#/admin';

// HashRouter (#/card/...) so deep links work on GitHub Pages, which has no
// server-side rewrite to index.html.
export function App() {
  return (
    <HashRouter>
      {isDemo && <div className="demo-banner">Preview with sample data. Not connected to the league database yet.</div>}
      <Routes>
        <Route path="/" element={<CardList />} />
        <Route path="/card/:cardId" element={<CardPage />} />
        <Route path="/admin" element={<StaffGate adminOnly />}>
          <Route index element={<AdminHome />} />
          <Route path="card/:cardId" element={<AdminCard />} />
          <Route path="athletes" element={<AdminAthletes />} />
        </Route>
        <Route path="/scorer" element={<StaffGate />}>
          <Route index element={<ScorerHome />} />
          <Route path="card/:cardId" element={<ScorerCard />} />
        </Route>
        <Route path="*" element={<CardList />} />
      </Routes>
    </HashRouter>
  );
}
