import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import { money } from '../lib/format.js';

// net buy/sell share -> colour: green when mostly bought, orange when mostly sold
function color(ratio) {
  const t = Math.max(-1, Math.min(1, ratio));
  const g = [15, 138, 95], r = [194, 65, 12], n = [120, 126, 136];
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const c = t >= 0 ? mix(n, g, t) : mix(n, r, -t);
  return `rgb(${c.join(',')})`;
}

function Cell(props) {
  const { x, y, width, height, depth, name, ratio, onPick, t } = props;
  if (depth === 1) {
    return (
      <g>
        <rect x={x} y={y} width={width} height={height} fill="none" stroke="var(--bg)" strokeWidth={3} />
        {width > 70 && height > 22 && (
          <text x={x + 6} y={y + 15} fill="#fff" fontSize={11} fontWeight={600} style={{ pointerEvents: 'none', textTransform: 'uppercase', letterSpacing: '.04em', opacity: 0.9 }}>{name}</text>
        )}
      </g>
    );
  }
  if (depth !== 2) return null;
  return (
    <g style={{ cursor: 'pointer' }} onClick={() => onPick?.(t)}>
      <rect x={x} y={y} width={width} height={height} fill={color(ratio)} stroke="var(--bg)" strokeWidth={1} />
      {width > 34 && height > 18 && (
        <text x={x + width / 2} y={y + height / 2 + 4} textAnchor="middle" fill="#fff" fontSize={Math.min(14, Math.max(9, width / 5))} fontFamily="var(--mono)" fontWeight={600} style={{ pointerEvents: 'none' }}>{t}</text>
      )}
    </g>
  );
}

function Tip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  if (!d.t) return null;
  return (
    <div className="tt">
      <div className="h">{d.t} · {d.fullName}</div>
      <div className="muted" style={{ marginBottom: 4 }}>{d.sector}</div>
      <div className="row"><span className="buy">Bought</span><b>{money(d.buy)}</b></div>
      <div className="row"><span className="sell">Sold</span><b>{money(d.sell)}</b></div>
      <div className="row"><span>Trades</span><span>{d.n}</span></div>
    </div>
  );
}

export default function Heatmap({ holdings }) {
  const [minVol, setMinVol] = useState(1e6);
  const nav = useNavigate();
  const { tree, count, sectors } = useMemo(() => {
    const bySector = new Map();
    let count = 0;
    for (const h of holdings) {
      const vol = h.buy + h.sell;
      if (vol < minVol || h.sector === 'Money Market') continue;
      count++;
      if (!bySector.has(h.sector)) bySector.set(h.sector, []);
      bySector.get(h.sector).push({ name: h.t, t: h.t, fullName: h.name, sector: h.sector, size: vol, buy: h.buy, sell: h.sell, n: h.n, ratio: vol ? (h.buy - h.sell) / vol : 0 });
    }
    const tree = [...bySector.entries()].map(([name, children]) => ({ name, children })).sort((a, b) => b.children.reduce((n, c) => n + c.size, 0) - a.children.reduce((n, c) => n + c.size, 0));
    return { tree, count, sectors: bySector.size };
  }, [holdings, minVol]);
  return (
    <div>
      <div className="card-head">
        <div>
          <h2>Where the money went</h2>
          <div className="sub">{count} stocks & ETFs · {sectors} sectors · size = trading volume · colour = net buying vs selling</div>
        </div>
        <label className="filters muted">
          Min. volume
          <select className="sel" value={minVol} onChange={(e) => setMinVol(+e.target.value)}>
            {[1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6].map((v) => <option key={v} value={v}>{money(v, { digits: 2 }).replace('.00', '')}</option>)}
          </select>
        </label>
      </div>
      <ResponsiveContainer width="100%" height={460}>
        <Treemap data={tree} dataKey="size" isAnimationActive={false} content={<Cell onPick={(t) => nav(`/stock/${t}`)} />}>
          <Tooltip content={<Tip />} />
        </Treemap>
      </ResponsiveContainer>
      <div className="sub" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <span>Mostly sold</span>
        <span style={{ width: 160, height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${color(-1)}, ${color(0)}, ${color(1)})` }} />
        <span>Mostly bought</span>
      </div>
    </div>
  );
}
