import { HashRouter, Route, Routes } from 'react-router-dom';
import { isDemo } from './lib/api';
import { CardList } from './pages/CardList';
import { CardPage } from './pages/CardPage';

// HashRouter (#/card/...) so deep links work on GitHub Pages, which has no
// server-side rewrite to index.html.
export function App() {
  return (
    <HashRouter>
      {isDemo && <div className="demo-banner">Preview with sample data. Not connected to the league database yet.</div>}
      <Routes>
        <Route path="/" element={<CardList />} />
        <Route path="/card/:cardId" element={<CardPage />} />
        <Route path="*" element={<CardList />} />
      </Routes>
    </HashRouter>
  );
}
