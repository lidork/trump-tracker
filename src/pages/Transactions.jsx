import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useJSON, useSummary } from '../lib/data.js';
import { date, int, range, typeLabel } from '../lib/format.js';

const PAGE = 100;

export default function Transactions() {
  const { data } = useJSON('/data/transactions.json');
  const { data: summary } = useSummary();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(0);
  const q = params.get('q') || '';
  const asset = params.get('asset') || 'All';
  const type = params.get('type') || 'All';
  const set = (k, v) => { const p = new URLSearchParams(params); if (!v || v === 'All') p.delete(k); else p.set(k, v); setParams(p, { replace: true }); setPage(0); };

  const rows = useMemo(() => {
    if (!data) return [];
    const s = q.trim().toLowerCase();
    const ai = asset === 'All' ? -1 : data.assets.indexOf(asset);
    const out = [];
    for (let i = data.rows.length - 1; i >= 0; i--) {
      const r = data.rows[i];
      if (ai >= 0 && r[7] !== ai) continue;
      if (type !== 'All' && r[1] !== type) continue;
      if (s && !(r[4] || '').toLowerCase().startsWith(s) && !data.descs[r[5]].toLowerCase().includes(s)) continue;
      out.push(r);
    }
    return out;
  }, [data, q, asset, type]);

  if (!data) return <div className="loading">Loading transactions…</div>;
  const filings = summary?.filings || [];
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const pages = Math.ceil(rows.length / PAGE);
  return (
    <>
      <section className="hero">
        <h1>All transactions</h1>
        <p>Every row read from the filings, including bonds and rows the matcher couldn't tie to a ticker. Descriptions are shown as written (OCR errors included).</p>
      </section>
      <section className="card section">
        <div className="filters" style={{ marginBottom: 12 }}>
          <input placeholder="Filter by ticker or description…" value={q} onChange={(e) => set('q', e.target.value)} aria-label="Filter transactions" />
          <select className="sel" value={asset} onChange={(e) => set('asset', e.target.value)} aria-label="Asset type">
            <option>All</option>
            {[...data.assets].sort().map((a) => <option key={a}>{a}</option>)}
          </select>
          <div className="seg">
            {[['All', 'All'], ['B', 'Buys'], ['S', 'Sells']].map(([k, l]) => <button key={k} className={type === k ? 'on' : ''} onClick={() => set('type', k)}>{l}</button>)}
          </div>
          <span className="muted" style={{ marginLeft: 'auto' }}>{int(rows.length)} rows</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Ticker</th><th>Description (as filed)</th><th>Asset</th><th>Amount range</th><th>Filing</th></tr></thead>
            <tbody>
              {shown.map((r, i) => {
                const f = filings[r[6]];
                return (
                  <tr key={page * PAGE + i}>
                    <td style={{ whiteSpace: 'nowrap' }}>{date(r[0])}</td>
                    <td><span className={`tag ${r[1]}`}>{typeLabel[r[1]]}</span></td>
                    <td>{r[4] ? <Link className="tk" to={`/stock/${r[4]}`}>{r[4]}</Link> : <span className="muted">—</span>}</td>
                    <td className="desc">{data.descs[r[5]]}</td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{data.assets[r[7]]}</td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{range(r[2], r[3])}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{f ? <a className="link" href={f.url} target="_blank" rel="noreferrer">{date(f.filed)}</a> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="pager">
            <button disabled={page === 0} onClick={() => setPage((p) => p - 1)}>← Newer</button>
            <span className="muted">Page {page + 1} of {pages}</span>
            <button disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Older →</button>
          </div>
        )}
      </section>
    </>
  );
}
