import { Link, useParams } from 'react-router-dom';
import { useSummary } from '../lib/data.js';
import { money } from '../lib/format.js';
import Leaderboard from '../components/Leaderboard.jsx';

export default function Sector() {
  const { sector } = useParams();
  const { data } = useSummary();
  if (!data) return <div className="loading">Loading…</div>;
  const holdings = data.holdings.filter((h) => h.sector === sector);
  const buy = holdings.reduce((n, h) => n + h.buy, 0), sell = holdings.reduce((n, h) => n + h.sell, 0);
  return (
    <>
      <Link to="/" className="back">← Dashboard</Link>
      <div className="stock-head">
        <div>
          <div className="muted">Sector</div>
          <h1>{sector}</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div><span className="buy">{money(buy)} bought</span> · <span className="sell">{money(sell)} sold</span></div>
          <div className="muted">{holdings.length} holdings</div>
        </div>
      </div>
      <section className="card section">
        {holdings.length ? <Leaderboard holdings={holdings} fixedSector={sector} limit={50} /> : <div className="muted">No holdings in this sector.</div>}
      </section>
    </>
  );
}
