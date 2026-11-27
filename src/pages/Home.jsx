import { Link } from 'react-router-dom';
import { useSummary } from '../lib/data.js';
import { date, int, money, pct } from '../lib/format.js';
import DailyChart from '../components/DailyChart.jsx';
import Heatmap from '../components/Heatmap.jsx';
import Leaderboard from '../components/Leaderboard.jsx';

function Kpi({ label, value, hint, cls }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className={`value ${cls || ''}`}>{value}</div>
      <div className="hint">{hint}</div>
    </div>
  );
}

function AssetMix({ classes }) {
  const max = Math.max(...classes.map((c) => Math.max(c.buy, c.sell)));
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>By asset type</h2>
          <div className="sub">Estimated volume · bonds have no ticker and are grouped</div>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 9 }}>
        {classes.map((c) => (
          <div key={c.asset} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) 2fr', gap: 10, alignItems: 'center' }}>
            <div style={{ fontSize: 13 }}>
              {c.asset === 'Municipal Bonds' || c.asset === 'Corporate Bonds' || c.asset === 'Unidentified'
                ? <Link to={`/transactions?asset=${encodeURIComponent(c.asset)}`}>{c.asset}</Link>
                : <Link to={`/sector/${encodeURIComponent(c.asset)}`}>{c.asset}</Link>}
              <div className="muted" style={{ fontSize: 11.5 }}>{int(c.n)} trades</div>
            </div>
            <div>
              <div title={`Bought ${money(c.buy)}`} style={{ height: 8, borderRadius: 4, background: 'var(--buy)', width: `${(c.buy / max) * 100}%`, minWidth: c.buy ? 2 : 0 }} />
              <div title={`Sold ${money(c.sell)}`} style={{ height: 8, borderRadius: 4, background: 'var(--sell)', width: `${(c.sell / max) * 100}%`, marginTop: 3, minWidth: c.sell ? 2 : 0 }} />
              <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}><span className="buy">{money(c.buy)}</span> · <span className="sell">{money(c.sell)}</span></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Pnl({ p }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Estimated gain or loss since each trade</h2>
          <div className="sub">Stocks & ETFs with market prices · marked at the {date(p.asOf)} close · {int(p.tickers)} tickers, {int(p.transactions)} trades</div>
        </div>
      </div>
      <div className="pnl-grid">
        <div className="box">
          <div className="muted">Estimate (range midpoints)</div>
          <div className={`v ${p.pnl >= 0 ? 'buy' : 'sell'}`}>{money(p.pnl, { sign: true })}</div>
          <div className="muted" style={{ fontSize: 12 }}>{pct(p.pnl / (p.cost + p.proceeds), 2)} of traded value</div>
        </div>
        <div className="box">
          <div className="muted">Best case</div>
          <div className="v buy">{money(p.best, { sign: true })}</div>
          <div className="muted" style={{ fontSize: 12 }}>winners at the top of their range, losers at the bottom</div>
        </div>
        <div className="box">
          <div className="muted">Worst case</div>
          <div className="v sell">{money(p.worst, { sign: true })}</div>
          <div className="muted" style={{ fontSize: 12 }}>the reverse</div>
        </div>
      </div>
      <p className="sub" style={{ marginTop: 12 }}>
        A purchase counts as a gain if the price is higher now than on the trade date; a sale counts as a gain if the price has fallen since (a loss avoided).
        Each trade's dollar size is unknown within its disclosed range, so the true figure lies anywhere between the best and worst case. <Link className="link" to="/about">Method</Link>
      </p>
    </div>
  );
}

export default function Home() {
  const { data, error } = useSummary();
  if (error) return <div className="loading">Couldn't load data: {String(error.message)}</div>;
  if (!data) return <div className="loading">Loading disclosures…</div>;
  const { totals: t, portfolio, filings } = data;
  const latest = filings.at(-1);
  const review = filings.filter((f) => f.status !== 'ok');
  return (
    <>
      <section className="hero">
        <h1>What President Trump's portfolio is buying and selling</h1>
        <p>
          Every securities trade reported on his OGE Form 278-T disclosures since mid-2025, read from the published PDFs and checked for new filings every day.
          Values are disclosed only as ranges, so totals are estimates.
        </p>
        <div className="meta">
          <span className="pill"><span className="dot" />Latest filing {date(latest?.filed)}</span>
          <span className="pill">Trades {date(t.from)} – {date(t.to)}</span>
          <span className="pill">{filings.length} reports</span>
          <Link className="pill" to="/timeline" style={{ color: 'var(--accent)' }}>Timeline: presidential actions vs. trades →</Link>
        </div>
      </section>

      {review.length > 0 && (
        <div className="notice section">
          <b>Note:</b> {review.length === 1 ? 'one filing has' : `${review.length} filings have`} parts that couldn't be read reliably and {review.length === 1 ? 'is' : 'are'} awaiting review — see <Link className="link" to="/filings">Filings</Link>.
        </div>
      )}

      <div className="grid-kpi section">
        <Kpi label="Transactions" value={int(t.transactions)} hint={<><span className="buy">{int(t.buys)} buys</span> · <span className="sell">{int(t.sells)} sells</span></>} />
        <Kpi label="Est. volume" value={money(t.buyVolume + t.sellVolume)} hint={`range ${money(t.buyLow + t.sellLow)} – ${money(t.buyHigh + t.sellHigh)}`} />
        <Kpi label="Net flow" value={money(t.buyVolume - t.sellVolume, { sign: true })} cls={t.buyVolume >= t.sellVolume ? 'buy' : 'sell'} hint="estimated buys minus sells" />
        <Kpi label="Est. gain / loss" value={money(portfolio.pnl, { sign: true })} cls={portfolio.pnl >= 0 ? 'buy' : 'sell'} hint={`${money(portfolio.worst)} to ${money(portfolio.best, { sign: true })}`} />
      </div>

      <section className="card section">
        <div className="card-head">
          <div>
            <h2>Trading activity</h2>
            <div className="sub">All holdings including bonds · by trade date</div>
          </div>
        </div>
        <DailyChart rows={data.daily} />
      </section>

      <section className="card section">
        <Heatmap holdings={data.holdings} />
      </section>

      <section className="card section">
        <div className="card-head">
          <div>
            <h2>Leaderboard</h2>
            <div className="sub">{int(t.tickers)} identified stocks & ETFs</div>
          </div>
        </div>
        <Leaderboard holdings={data.holdings} limit={20} />
      </section>

      <div className="two section">
        <Pnl p={portfolio} />
        <AssetMix classes={data.assetClasses} />
      </div>
    </>
  );
}
