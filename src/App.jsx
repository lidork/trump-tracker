import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useLocation } from 'react-router-dom';
import { useSummary } from './lib/data.js';
import { date } from './lib/format.js';
import Home from './pages/Home.jsx';
import Stock from './pages/Stock.jsx';
import Sector from './pages/Sector.jsx';
import Transactions from './pages/Transactions.jsx';
import Filings from './pages/Filings.jsx';
import About from './pages/About.jsx';
import Timeline from './pages/Timeline.jsx';

function Search({ holdings }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || !holdings) return [];
    const starts = [], has = [];
    for (const h of holdings) {
      const t = h.t.toLowerCase(), n = h.name.toLowerCase();
      if (t === s || t.startsWith(s) || n.startsWith(s)) starts.push(h);
      else if (n.includes(s)) has.push(h);
      if (starts.length > 8) break;
    }
    return [...starts, ...has].slice(0, 8);
  }, [q, holdings]);
  const go = (h) => { nav(`/stock/${h.t}`); setQ(''); setOpen(false); };
  return (
    <div className="search">
      <input
        value={q}
        placeholder="Search ticker or company…"
        aria-label="Search ticker or company"
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { setSel((s) => Math.min(s + 1, results.length - 1)); e.preventDefault(); }
          if (e.key === 'ArrowUp') { setSel((s) => Math.max(s - 1, 0)); e.preventDefault(); }
          if (e.key === 'Enter' && results[sel]) go(results[sel]);
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && results.length > 0 && (
        <div className="results">
          {results.map((h, i) => (
            <Link key={h.t} to={`/stock/${h.t}`} className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); go(h); }}>
              <span className="tk">{h.t}</span>
              <span>{h.name}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function ThemeButton() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('theme') || ''; } catch { return ''; }
  });
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    else delete document.documentElement.dataset.theme;
    try { theme ? localStorage.setItem('theme', theme) : localStorage.removeItem('theme'); } catch { /* storage blocked */ }
  }, [theme]);
  const dark = theme ? theme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return (
    <button className="theme-btn" aria-label="Toggle dark mode" title="Toggle dark mode" onClick={() => setTheme(dark ? 'light' : 'dark')}>
      {dark ? '☀' : '☾'}
    </button>
  );
}

export default function App() {
  const { data } = useSummary();
  const loc = useLocation();
  const top = useRef(null);
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  const latest = data?.filings?.at(-1);
  return (
    <>
      <header className="top" ref={top}>
        <div className="wrap">
          <Link to="/" className="brand">
            <span className="logo">
              <svg width="18" height="18" viewBox="0 0 32 32"><path d="M5 23l7-8 6 5 9-11" stroke="#34d399" strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <span>Trump Trades<small>Disclosure tracker</small></span>
          </Link>
          <nav className="nav">
            <NavLink to="/" end>Dashboard</NavLink>
            <NavLink to="/timeline">Timeline</NavLink>
            <NavLink to="/transactions">Transactions</NavLink>
            <NavLink to="/filings">Filings</NavLink>
            <NavLink to="/about">Method</NavLink>
          </nav>
          <Search holdings={data?.holdings} />
          <ThemeButton />
        </div>
      </header>
      <main className="wrap">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/stock/:ticker" element={<Stock />} />
          <Route path="/sector/:sector" element={<Sector />} />
          <Route path="/timeline" element={<Timeline />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/filings" element={<Filings />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<div className="loading">Page not found. <Link className="link" to="/">Back to the dashboard</Link></div>} />
        </Routes>
      </main>
      <footer className="wrap footer">
        <p>
          Source: OGE Form 278-T periodic transaction reports published by the{' '}
          <a href="https://extapps2.oge.gov/201/Presiden.nsf/President%20and%20Vice%20President%20Index?OpenView" target="_blank" rel="noreferrer">U.S. Office of Government Ethics</a>.
          Checked daily{data ? `; last update ${date(data.generatedAt.slice(0, 10))}` : ''}{latest ? `, latest filing ${date(latest.filed)}` : ''}.
        </p>
        <p>
          Amounts are disclosed only as ranges; dollar figures here use range midpoints and are estimates. Rows are machine-read from scanned PDFs and may contain errors.
          Not affiliated with any government agency. Not investment advice. <Link to="/about">How this works</Link> · <a href="https://github.com/lidork/trump-tracker" target="_blank" rel="noreferrer">Source code</a>
        </p>
      </footer>
    </>
  );
}
