import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { AutoTag, EventSources } from './Timeline.jsx';
import { useJSON, useSummary } from '../lib/data.js';
import { date, money, monthLabel, pct, range, typeLabel } from '../lib/format.js';

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tt">
      <div className="h">{date(d.date)}</div>
      {d.close != null && <div className="row"><span>Close</span><b>${d.close.toFixed(2)}</b></div>}
      {d.trades?.map((t, i) => (
        <div key={i} className="row"><span className={t[1] === 'B' ? 'buy' : 'sell'}>{typeLabel[t[1]]}</span><span>{range(t[2], t[3])}</span></div>
      ))}
      {d.events?.map((e) => (
        <div key={e.id} style={{ marginTop: 6, maxWidth: 240 }}><span className="evt-dot">{e.n}</span> {e.title}</div>
      ))}
    </div>
  );
}

export default function Stock() {
  const { ticker } = useParams();
  const { data, error } = useJSON(`/data/stocks/${encodeURIComponent(ticker)}.json`);
  const { data: summary } = useSummary();
  const h = summary?.holdings.find((x) => x.t === ticker);
  const chart = useMemo(() => {
    if (!data) return [];
    const byDate = new Map(data.prices.map(([d, c]) => [d, { date: d, close: c }]));
    for (const t of data.tx) {
      const p = byDate.get(t[0]) || { date: t[0], close: null };
      p.trades = [...(p.trades || []), t];
      const px = t[5] ?? p.close;
      if (t[1] === 'B') p.buyAt = px; else if (t[1] === 'S') p.sellAt = px;
      byDate.set(t[0], p);
    }
    const pts = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    // attach each presidential action to the first trading day on or after it
    (data.events || []).forEach((e, i) => {
      const p = pts.find((x) => x.date >= e.date);
      if (p && pts[0].date <= e.date) p.events = [...(p.events || []), { ...e, n: i + 1 }];
    });
    return pts;
  }, [data]);
  const evMarks = chart.filter((p) => p.events);
  if (error) return <div className="loading">No disclosed trades found for {ticker}. <Link className="link" to="/">Back</Link></div>;
  if (!data) return <div className="loading">Loading {ticker}…</div>;
  const last = data.prices.at(-1);
  const first = data.prices[0];
  const filings = summary?.filings || [];
  return (
    <>
      <Link to="/" className="back">← Dashboard</Link>
      <div className="stock-head">
        <div>
          <span className="tk" style={{ fontSize: 14 }}>{data.t}</span>
          <h1>{data.name}</h1>
          <Link className="muted" to={`/sector/${encodeURIComponent(data.sector)}`}>{data.sector}</Link>
        </div>
        {last && (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 28, fontWeight: 650 }}>${last[1].toFixed(2)}</div>
            <div className="muted">close {date(last[0])} · {pct(last[1] / first[1] - 1)} since {date(first[0])}</div>
          </div>
        )}
      </div>

      {h && (
        <div className="grid-kpi section">
          <div className="card kpi"><div className="label">Bought</div><div className="value buy">{money(h.buy)}</div><div className="hint">est., range midpoints</div></div>
          <div className="card kpi"><div className="label">Sold</div><div className="value sell">{money(h.sell)}</div><div className="hint">est., range midpoints</div></div>
          <div className="card kpi"><div className="label">Trades</div><div className="value">{h.n}</div><div className="hint">{date(h.first)} – {date(h.last)}</div></div>
          <div className="card kpi"><div className="label">Est. gain / loss</div><div className={`value ${h.pnl >= 0 ? 'buy' : 'sell'}`}>{h.pnl == null ? '—' : money(h.pnl, { sign: true })}</div><div className="hint">since each trade, at latest close</div></div>
        </div>
      )}

      {data.prices.length > 0 && (
        <section className="card section">
          <div className="card-head"><div><h2>Price and trades</h2><div className="sub">Daily close · <span className="buy">▲ purchase</span> · <span className="sell">▼ sale</span>{evMarks.length > 0 && <> · <span style={{ color: 'var(--accent)' }}>┆ presidential action</span></>}</div></div></div>
          <ResponsiveContainer width="100%" height={320}>
            <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="date" tickFormatter={monthLabel} tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'var(--border)' }} minTickGap={40} />
              <YAxis domain={['auto', 'auto']} tickFormatter={(v) => `$${v}`} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
              <Tooltip content={<Tip />} />
              {evMarks.map((p) => (
                <ReferenceLine key={p.date} x={p.date} stroke="var(--accent)" strokeDasharray="3 3" strokeOpacity={0.8}
                  label={{ value: p.events.map((e) => e.n).join(','), position: 'insideTopLeft', fill: 'var(--accent)', fontSize: 11, fontWeight: 700 }} />
              ))}
              <Line dataKey="close" stroke="var(--text)" strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
              <Scatter dataKey="buyAt" fill="var(--buy)" shape="triangle" isAnimationActive={false} />
              <Scatter dataKey="sellAt" fill="var(--sell)" shape={(p) => (p.payload?.sellAt == null ? <g /> : <path d={`M${p.cx - 6},${p.cy - 5}L${p.cx + 6},${p.cy - 5}L${p.cx},${p.cy + 6}Z`} fill="var(--sell)" />)} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </section>
      )}

      {data.events?.length > 0 && (
        <section className="card section">
          <div className="card-head"><div><h2>Presidential actions affecting {data.t}</h2><div className="sub">With this account's trades in {data.t} around each one · <Link className="link" to="/timeline">full timeline</Link></div></div></div>
          <div className="evt-mini-list">
            {data.events.map((e, i) => (
              <div key={e.id} className="evt-mini">
                <div className="evt-meta"><span className="evt-dot sm">{i + 1}</span><b>{date(e.date)}</b><span className="evt-cat">{e.category}</span>{e.auto && <AutoTag />}</div>
                <h3><Link to={`/timeline#${e.id}`}>{e.title}</Link></h3>
                <p>{e.summary}</p>
                <div className="evt-stats">
                  {[['30 days before', e.before], ['Same day', e.onDay], ['30 days after', e.after]].map(([label, w]) => (
                    <div key={label}><span className="muted">{label}</span><b>{w.n ? [w.buyN && `${w.buyN} buy${w.buyN > 1 ? 's' : ''} ${money(w.buy)}`, w.sellN && `${w.sellN} sale${w.sellN > 1 ? 's' : ''} ${money(w.sell)}`].filter(Boolean).join(' · ') : 'no trades'}</b></div>
                  ))}
                  <div><span className="muted">Price, next 5 days</span><b className={e.move?.d5 == null ? '' : e.move.d5 >= 0 ? 'buy' : 'sell'}>{e.move?.d5 == null ? '—' : pct(e.move.d5)}</b></div>
                </div>
                {e.coverage !== 'full' && <div className="evt-quiet">Trades after the latest disclosure haven't been reported yet.</div>}
                <EventSources sources={e.sources} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card section">
        <div className="card-head"><div><h2>Disclosed transactions</h2><div className="sub">{data.tx.length} rows as read from the filings</div></div></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Amount range</th><th className="num">Price</th><th className="num">Est. P&amp;L</th><th>As written in the filing</th><th>Filing</th></tr></thead>
            <tbody>
              {[...data.tx].reverse().map((t, i) => {
                const f = filings[t[7]];
                return (
                  <tr key={i}>
                    <td style={{ whiteSpace: 'nowrap' }}>{date(t[0])}</td>
                    <td><span className={`tag ${t[1]}`}>{typeLabel[t[1]]}</span></td>
                    <td className="mono" style={{ whiteSpace: 'nowrap' }}>{range(t[2], t[3])}</td>
                    <td className="num">{t[5] ? `$${t[5].toFixed(2)}` : '—'}</td>
                    <td className={`num ${t[6] == null ? 'muted' : t[6] >= 0 ? 'buy' : 'sell'}`}>{t[6] == null ? '—' : money(t[6], { sign: true })}</td>
                    <td className="desc">{t[4]}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{f ? <a className="link" href={f.url} target="_blank" rel="noreferrer">{date(f.filed)}</a> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
