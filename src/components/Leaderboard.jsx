import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../lib/format.js';

const MODES = [
  ['netBuy', 'Biggest net buys', (h) => h.net, (h) => h.net > 0],
  ['netSell', 'Biggest net sells', (h) => -h.net, (h) => h.net < 0],
  ['volume', 'Highest volume', (h) => h.buy + h.sell],
  ['active', 'Most trades', (h) => h.n],
  ['best', 'Most profitable', (h) => h.pnl ?? -Infinity, (h) => h.pnl != null && h.pnl > 0],
  ['worst', 'Least profitable', (h) => -(h.pnl ?? Infinity), (h) => h.pnl != null && h.pnl < 0],
];

export default function Leaderboard({ holdings, fixedSector, limit = 25 }) {
  const [mode, setMode] = useState('netBuy');
  const [sector, setSector] = useState(fixedSector || 'All');
  const [showAll, setShowAll] = useState(false);
  const sectors = useMemo(() => ['All', ...[...new Set(holdings.map((h) => h.sector))].sort()], [holdings]);
  const rows = useMemo(() => {
    const [, , key, keep = () => true] = MODES.find((m) => m[0] === mode);
    return holdings.filter((h) => (sector === 'All' || h.sector === sector) && keep(h)).sort((a, b) => key(b) - key(a));
  }, [holdings, mode, sector]);
  const shown = showAll ? rows : rows.slice(0, limit);
  return (
    <div>
      <div className="filters" style={{ marginBottom: 12, justifyContent: 'space-between' }}>
        <div className="seg">
          {MODES.map(([k, label]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{label}</button>)}
        </div>
        {!fixedSector && (
          <select className="sel" value={sector} onChange={(e) => setSector(e.target.value)} aria-label="Filter by sector">
            {sectors.map((s) => <option key={s}>{s}</option>)}
          </select>
        )}
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Ticker</th><th>Name</th>{!fixedSector && <th>Sector</th>}
              <th className="num">Bought</th><th className="num">Sold</th><th className="num">Net</th><th className="num">Trades</th><th className="num" title="Estimated gain/loss since each trade, at the latest close">Est. P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((h, i) => (
              <tr key={h.t}>
                <td className="muted">{i + 1}</td>
                <td><Link to={`/stock/${h.t}`} className="tk">{h.t}</Link></td>
                <td><Link to={`/stock/${h.t}`}>{h.name}</Link></td>
                {!fixedSector && <td><Link to={`/sector/${encodeURIComponent(h.sector)}`} className="muted">{h.sector}</Link></td>}
                <td className="num">{money(h.buy)}</td>
                <td className="num">{money(h.sell)}</td>
                <td className={`num ${h.net >= 0 ? 'buy' : 'sell'}`}>{money(h.net, { sign: true })}</td>
                <td className="num">{h.n}</td>
                <td className={`num ${h.pnl == null ? 'muted' : h.pnl >= 0 ? 'buy' : 'sell'}`}>{h.pnl == null ? '—' : money(h.pnl, { sign: true })}</td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={9} className="muted">Nothing matches.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div className="pager"><button onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show top ' + limit : `Show all ${rows.length}`}</button></div>
      )}
    </div>
  );
}
