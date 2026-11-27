import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { date, money, monthLabel } from '../lib/format.js';

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="tt">
      <div className="h">{d.label}</div>
      {d.buy > 0 && <div className="row"><span className="buy">Bought</span><b>{money(d.buy)}</b></div>}
      {d.buy > 0 && <div className="row muted"><span>range</span><span>{money(d.buyLow)} – {money(d.buyHigh)}</span></div>}
      {d.sell > 0 && <div className="row"><span className="sell">Sold</span><b>{money(d.sell)}</b></div>}
      {d.sell > 0 && <div className="row muted"><span>range</span><span>{money(d.sellLow)} – {money(d.sellHigh)}</span></div>}
      <div className="row"><span>Net</span><b className={d.net >= 0 ? 'buy' : 'sell'}>{money(d.net, { sign: true })}</b></div>
      <div className="row muted"><span>Trades</span><span>{d.n}</span></div>
      {d.events?.map((m) => (
        <div key={m.label + m.title} style={{ marginTop: 6, maxWidth: 240 }}><span className="evt-dot">{m.label}</span> {m.title}</div>
      ))}
    </div>
  );
}

/** Daily or weekly buy/sell volume. rows: [{date, buy, sell, buyLow, ...}] */
const weekOf = (iso) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

/** markers: optional [{date, label, title}] drawn as vertical lines (e.g. presidential actions). */
export default function DailyChart({ rows, height = 280, markers = [], initialGran = 'week' }) {
  const [mode, setMode] = useState('split');
  const [gran, setGran] = useState(initialGran);
  const bucket = (iso) => (gran === 'week' ? weekOf(iso) : iso);
  const data = useMemo(() => {
    const groups = new Map();
    const blank = (key) => ({ date: key, buy: 0, sell: 0, buyLow: 0, buyHigh: 0, sellLow: 0, sellHigh: 0, n: 0, events: [] });
    for (const r of rows) {
      const key = bucket(r.date);
      const g = groups.get(key) || blank(key);
      for (const k of ['buy', 'sell', 'buyLow', 'buyHigh', 'sellLow', 'sellHigh', 'n']) g[k] += r[k] || 0;
      groups.set(key, g);
    }
    const first = rows[0]?.date, last = rows.at(-1)?.date;
    for (const m of markers) {
      if (!first || m.date < first || m.date > last) continue;
      const key = bucket(m.date);
      if (!groups.has(key)) groups.set(key, blank(key));
      groups.get(key).events.push(m);
    }
    return [...groups.values()].sort((a, b) => a.date.localeCompare(b.date)).map((g) => ({
      ...g, sellNeg: -g.sell, net: g.buy - g.sell, label: gran === 'week' ? `Week of ${date(g.date)}` : date(g.date),
    }));
  }, [rows, gran, markers]);
  const markerKeys = useMemo(() => data.filter((d) => d.events.length), [data]);
  const ticks = useMemo(() => {
    const seen = new Set();
    return data.filter((d) => { const m = d.date.slice(0, 7); if (seen.has(m)) return false; seen.add(m); return true; }).map((d) => d.date);
  }, [data]);
  return (
    <div>
      <div className="filters" style={{ marginBottom: 10 }}>
        <div className="seg">
          <button className={mode === 'split' ? 'on' : ''} onClick={() => setMode('split')}>Buys / Sells</button>
          <button className={mode === 'net' ? 'on' : ''} onClick={() => setMode('net')}>Net</button>
        </div>
        <div className="seg">
          <button className={gran === 'day' ? 'on' : ''} onClick={() => setGran('day')}>Daily</button>
          <button className={gran === 'week' ? 'on' : ''} onClick={() => setGran('week')}>Weekly</button>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} stackOffset="sign" margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap={1}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="date" ticks={ticks} tickFormatter={monthLabel} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={{ stroke: 'var(--border)' }} tickLine={false} minTickGap={20} />
          <YAxis tickFormatter={(v) => money(v, { digits: 0 })} tick={{ fill: 'var(--muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={58} />
          <Tooltip content={<Tip />} cursor={{ fill: 'var(--surface-2)' }} />
          <ReferenceLine y={0} stroke="var(--faint)" />
          {markerKeys.map((d) => (
            <ReferenceLine key={'m' + d.date} x={d.date} stroke="var(--accent)" strokeDasharray="3 3" strokeOpacity={0.6} />
          ))}
          {mode === 'split' ? (
            <>
              <Bar dataKey="buy" stackId="a" fill="var(--buy)" isAnimationActive={false} />
              <Bar dataKey="sellNeg" stackId="a" fill="var(--sell)" isAnimationActive={false} />
            </>
          ) : (
            <Bar dataKey="net" isAnimationActive={false}>
              {data.map((d) => <Cell key={d.date} fill={d.net >= 0 ? 'var(--buy)' : 'var(--sell)'} />)}
            </Bar>
          )}
        </BarChart>
      </ResponsiveContainer>
      <div className="sub" style={{ display: 'flex', gap: 16, marginTop: 6 }}>
        <span><span className="buy">■</span> Purchases (above zero)</span>
        <span><span className="sell">■</span> Sales (below zero)</span>
        <span>Bar = sum of range midpoints · hover for the disclosed min–max</span>
      </div>
    </div>
  );
}
