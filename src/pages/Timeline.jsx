import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useJSON, useSummary } from '../lib/data.js';
import { date, money, pct } from '../lib/format.js';
import DailyChart from '../components/DailyChart.jsx';

const hasTrades = (e) => e.related.some((r) => r.before.n + r.onDay.n + r.after.n > 0);

function Flow({ w }) {
  if (!w.n) return <span className="muted">—</span>;
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      {w.buyN > 0 && <span className="buy">{w.buyN} buy{w.buyN > 1 ? 's' : ''} {money(w.buy)}</span>}
      {w.buyN > 0 && w.sellN > 0 && <br />}
      {w.sellN > 0 && <span className="sell">{w.sellN} sale{w.sellN > 1 ? 's' : ''} {money(w.sell)}</span>}
    </span>
  );
}

const Move = ({ m, k = 'd5' }) => (m?.[k] == null ? <span className="muted">—</span> : <span className={m[k] >= 0 ? 'buy' : 'sell'}>{pct(m[k])}</span>);

export const AutoTag = () => (
  <span className="evt-auto" title="Found and summarized automatically from news coverage and the Federal Register. Check the linked sources.">Added automatically</span>
);

export function EventSources({ sources }) {
  return (
    <div className="evt-sources">
      Read more:{' '}
      {sources.map((s, i) => (
        <span key={s.url}>{i > 0 && ' · '}<a className="link" href={s.url} target="_blank" rel="noreferrer" title={s.title}>{s.publisher}</a></span>
      ))}
    </div>
  );
}

function EventCard({ e, n, coverTo }) {
  const traded = e.related.filter((r) => r.before.n + r.onDay.n + r.after.n > 0);
  const quiet = e.related.filter((r) => !traded.includes(r));
  return (
    <article className="evt" id={e.id}>
      <div className="evt-rail"><span className="evt-dot">{n}</span></div>
      <div className="evt-body card">
        <div className="evt-meta"><b>{date(e.date)}</b><span className="evt-cat">{e.category}</span>{e.auto && <AutoTag />}</div>
        <h3>{e.title}</h3>
        <p>{e.summary}</p>

        {(traded.length > 0 || e.market) && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="evt-table">
              <thead>
                <tr><th>Security</th><th>30 days before</th><th>Same day</th><th>30 days after</th><th className="num" title="Trading in the 30 days before + same day, compared with this account's average 30-day volume in the same security">vs. usual</th><th className="num">Price, next 5 days</th></tr>
              </thead>
              <tbody>
                {e.market && (
                  <tr>
                    <td><b>All holdings</b><div className="muted" style={{ fontSize: 11.5 }}>price = S&amp;P 500 (SPY)</div></td>
                    <td><Flow w={e.market.before} /></td><td><Flow w={e.market.onDay} /></td><td><Flow w={e.market.after} /></td>
                    <td className="num">{e.market.normal ? `${((e.market.before.buy + e.market.before.sell + e.market.onDay.buy + e.market.onDay.sell) / e.market.normal).toFixed(1)}×` : '—'}</td>
                    <td className="num"><Move m={e.market.move} /></td>
                  </tr>
                )}
                {traded.map((r) => (
                  <tr key={r.t} className={r.onDay.n ? 'evt-hl' : ''}>
                    <td><Link className="tk" to={`/stock/${r.t}`}>{r.t}</Link> <span className="muted" style={{ fontSize: 12 }}>{r.name}</span></td>
                    <td><Flow w={r.before} /></td><td><Flow w={r.onDay} /></td><td><Flow w={r.after} /></td>
                    <td className="num">{r.ratio == null ? '—' : <span className={r.ratio >= 2 ? 'evt-ratio hi' : 'evt-ratio'}>{r.ratio.toFixed(1)}×</span>}</td>
                    <td className="num"><Move m={r.move} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {quiet.length > 0 && e.coverage !== 'none' && (
          <div className="evt-quiet">
            {traded.length || e.market ? 'No disclosed trades within 30 days in: ' : 'No disclosed trades within 30 days in the related securities: '}
            {quiet.map((r, i) => (
              <span key={r.t}>{i > 0 && ', '}{r.held ? <Link to={`/stock/${r.t}`}>{r.t}</Link> : r.t}{r.move?.d5 != null && <> (<Move m={r.move} /> in 5 days)</>}</span>
            ))}
          </div>
        )}
        {e.coverage !== 'full' && (
          <div className="evt-quiet">{e.coverage === 'none' ? 'After the latest disclosed trade' : 'Partly after the latest disclosed trade'} ({date(coverTo)}); trades around this date haven't been reported yet.</div>
        )}
        <EventSources sources={e.sources} />
      </div>
    </article>
  );
}

export default function Timeline() {
  const { data } = useJSON('/data/events.json');
  const { data: summary } = useSummary();
  const [cat, setCat] = useState('All');
  const [onlyTraded, setOnlyTraded] = useState(false);
  const { hash } = useLocation();
  useEffect(() => {
    if (!data || !summary || !hash) return;
    // wait a frame so the cards (and the chart above them) have rendered before scrolling
    const id = decodeURIComponent(hash.slice(1));
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 300);
    return () => clearTimeout(t);
  }, [data, summary, hash]);
  const numbered = useMemo(() => (data ? data.events.map((e, i) => ({ ...e, n: i + 1 })) : []), [data]);
  const cats = useMemo(() => ['All', ...new Set(numbered.map((e) => e.category))], [numbered]);
  const shown = numbered.filter((e) => (cat === 'All' || e.category === cat) && (!onlyTraded || hasTrades(e) || e.market)).reverse();
  const markers = useMemo(() => numbered.map((e) => ({ date: e.date, label: String(e.n), title: e.title })), [numbered]);
  const findings = useMemo(() => {
    const out = [];
    for (const e of numbered) for (const r of e.related) {
      if (r.onDay.n) out.push({ e, r, kind: 'same' });
      else if (r.ratio >= 2 && r.before.n >= 2) out.push({ e, r, kind: 'before' });
    }
    return out;
  }, [numbered]);
  if (!data || !summary) return <div className="loading">Loading timeline…</div>;
  return (
    <>
      <section className="hero">
        <h1>Presidential actions and the portfolio</h1>
        <p>
          Tariffs, executive orders, government stakes, contracts and public statements that moved specific companies, set against the trades disclosed for the President's accounts.
          For each event: trades in the related securities in the 30 days before, on the day, and after, and how that compares with the account's usual activity in that security.
        </p>
      </section>

      <div className="notice section">
        <b>Read with care:</b> the accounts hold thousands of securities and trade almost daily, so overlaps with news happen by chance. The White House says outside managers run the portfolio without the President's input.
        Timing shown here is not evidence of wrongdoing. Disclosed trades run {date(data.coverFrom)} – {date(data.coverTo)}, and most individual-stock trading begins in 2026.
      </div>

      <section className="card section">
        <div className="card-head">
          <div>
            <h2>Trading activity with events marked</h2>
            <div className="sub">Dashed lines are the events below · hover a bar to see which</div>
          </div>
        </div>
        <DailyChart rows={summary.daily} markers={markers} />
      </section>

      {findings.length > 0 && (
        <section className="card section">
          <div className="card-head">
            <div>
              <h2>Notable timing</h2>
              <div className="sub">Same-day trades in a related security, or at least 2× the usual activity in the 30 days before</div>
            </div>
          </div>
          <ul className="findings">
            {findings.map(({ e, r, kind }) => (
              <li key={e.id + r.t}>
                <span className="evt-dot sm">{e.n}</span>{' '}
                <Link className="tk" to={`/stock/${r.t}`}>{r.t}</Link>{' '}
                {kind === 'same'
                  ? <>{[r.onDay.buyN && `bought ${money(r.onDay.buy)}`, r.onDay.sellN && `sold ${money(r.onDay.sell)}`].filter(Boolean).join(' and ')} on {date(e.date)}, the same day as </>
                  : <>{r.before.n} trades ({r.ratio.toFixed(1)}× usual) in the 30 days before </>}
                <a href={`#${e.id}`} className="link">{e.title.charAt(0).toLowerCase() + e.title.slice(1)}</a>
                {r.move?.d5 != null && <span className="muted"> · price {pct(r.move.d5)} over the next 5 trading days</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="filters section">
        <div className="seg">
          {cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}
        </div>
        <label className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={onlyTraded} onChange={(e) => setOnlyTraded(e.target.checked)} /> Only events with related trades
        </label>
        <span className="muted" style={{ marginLeft: 'auto' }}>{shown.length} events · newest first</span>
      </div>

      <div className="evt-list">
        {shown.map((e) => <EventCard key={e.id} e={e} n={e.n} coverTo={data.coverTo} />)}
      </div>
    </>
  );
}
