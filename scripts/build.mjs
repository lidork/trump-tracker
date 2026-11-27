// Builds the site's data files (public/data/) from parsed filings + ticker matches + prices.
// Usage: node scripts/build.mjs [--no-prices]
import fs from 'node:fs';
import path from 'node:path';
import { Resolver, isBond, isMunicipal, loadJSON, saveJSON } from './lib/securities.mjs';
import { updatePrices, closeOn, pool } from './lib/prices.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'public', 'data');
const noPrices = process.argv.includes('--no-prices');

const manifest = loadJSON(path.join(DATA, 'filings.json'), []);
const resolver = new Resolver(loadJSON(path.join(DATA, 'reference', 'securities.json'), []), loadJSON(path.join(DATA, 'ticker-overrides.json'), {}));
const extraInfo = loadJSON(path.join(DATA, 'ticker-info.json'), {}); // manual names/sectors (e.g. money market funds)

const SECTOR = {
  Technology: 'Technology', Finance: 'Financials', 'Health Care': 'Healthcare', 'Consumer Discretionary': 'Consumer Discretionary',
  'Consumer Staples': 'Consumer Staples', Industrials: 'Industrials', Energy: 'Energy', Utilities: 'Utilities', 'Real Estate': 'Real Estate',
  'Basic Materials': 'Materials', Telecommunications: 'Communication Services', Miscellaneous: 'Other',
};
function etfSector(name) {
  if (/bond|treasury|income|yield|municipal|aggregate|credit|mortgage|tips|t-bill|short.term|intermediate/i.test(name)) return 'ETF — Bond';
  if (/gold|silver|commodit|oil|bitcoin|ether/i.test(name)) return 'ETF — Commodity';
  if (/select sector|sector spdr|technology|health care|financial|energy|industrial|utilities|real estate|semiconductor|biotech|consumer|materials|communication|bank|homebuilder|aerospace|software/i.test(name)) return 'ETF — Sector';
  return 'ETF — Broad';
}
const cleanName = (n) => (n || '').replace(/ - .*$/, '').replace(/\s+(Common Stock|Ordinary Shares|Class [A-C] Common Stock|Common Shares|American Depositary Shares.*)$/i, '').replace(/\s*\((The|DE|New)\)/g, '').trim();

// ---------- 1. load transactions ----------
const tx = [];
for (const f of manifest) {
  const file = path.join(DATA, 'filings', `${f.id}.json`);
  if (!fs.existsSync(file)) continue;
  for (const r of JSON.parse(fs.readFileSync(file, 'utf8'))) {
    if (!r.date || !r.low) continue;
    tx.push({ ...r, filing: f.id });
  }
}
tx.sort((a, b) => a.date.localeCompare(b.date) || a.filing.localeCompare(b.filing) || a.n - b.n);
console.log(`${tx.length} transactions from ${manifest.length} filings`);

// ---------- 2. classify / resolve ----------
const tickers = new Map(); // symbol -> info
for (const t of tx) {
  t.mid = t.high ? (t.low + t.high) / 2 : t.low;
  t.hi = t.high ?? t.low;
  if (isBond(t.description)) { t.asset = isMunicipal(t.description) ? 'Municipal Bonds' : 'Corporate Bonds'; continue; }
  const m = resolver.resolve(t.description);
  if (!m) { t.asset = 'Unidentified'; continue; }
  t.ticker = m.symbol;
  if (!tickers.has(m.symbol)) {
    const s = resolver.info(m.symbol) || {};
    const x = extraInfo[m.symbol] || {};
    tickers.set(m.symbol, {
      ticker: m.symbol,
      name: x.name || cleanName(s.name) || m.symbol,
      sector: x.sector || (s.etf ? etfSector(s.name || '') : SECTOR[s.sector] || 'Other'),
      etf: !!s.etf,
    });
  }
  t.asset = tickers.get(m.symbol).sector;
}

// ---------- 3. prices ----------
const PRICE_DIR = path.join(DATA, 'prices');
fs.mkdirSync(PRICE_DIR, { recursive: true });
const firstDate = tx[0]?.date || '2025-01-01';
const since = new Date(Date.parse(firstDate) - 14 * 86400000).toISOString().slice(0, 10);
const prices = new Map();
const eventList = loadJSON(path.join(DATA, 'events.json'), { events: [] }).events.sort((a, b) => a.date.localeCompare(b.date));
// held tickers + tickers named in events (for price reactions) + SPY as the market benchmark
const priced = [...new Set([...tickers.keys(), ...eventList.flatMap((e) => e.tickers), 'SPY'])].filter((t) => !extraInfo[t]?.noPrice);
let done = 0;
await pool(priced, 6, async (t) => {
  const p = noPrices
    ? (fs.existsSync(path.join(PRICE_DIR, `${t}.json`)) ? JSON.parse(fs.readFileSync(path.join(PRICE_DIR, `${t}.json`), 'utf8')) : null)
    : await updatePrices(PRICE_DIR, t, since).catch(() => null);
  if (p?.series?.length) prices.set(t, p.series);
  if (++done % 100 === 0) console.log(`  prices ${done}/${priced.length}`);
});
const asOf = [...prices.values()].reduce((m, s) => (s.at(-1)[0] > m ? s.at(-1)[0] : m), '');
console.log(`prices for ${prices.size}/${tickers.size} tickers, as of ${asOf}`);

// ---------- 4. per-transaction estimates ----------
// P&L of a trade from its date to `asOf`: a buy gains when the price rises; a sale "gains" when
// the price falls afterwards (money taken off the table). Low/high use the disclosed range bounds.
for (const t of tx) {
  const s = t.ticker && prices.get(t.ticker);
  if (!s) continue;
  const p0 = closeOn(s, t.date), p1 = s.at(-1)[1];
  if (!p0 || !p1) continue;
  const r = t.type === 'sale' ? 1 - p1 / p0 : t.type === 'purchase' ? p1 / p0 - 1 : null;
  if (r == null) continue;
  t.px = p0;
  t.ret = r;
}

// ---------- 5. aggregates ----------
const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
const buys = tx.filter((t) => t.type === 'purchase'), sells = tx.filter((t) => t.type === 'sale');
const pnlOf = (list, pick) => sum(list.filter((t) => t.ret != null), (t) => t.ret * pick(t));
const bestPick = (t) => (t.ret >= 0 ? t.hi : t.low), worstPick = (t) => (t.ret >= 0 ? t.low : t.hi);
const pricedTx = tx.filter((t) => t.ret != null);
const portfolio = {
  asOf,
  tickers: new Set(pricedTx.map((t) => t.ticker)).size,
  transactions: pricedTx.length,
  cost: sum(pricedTx.filter((t) => t.type === 'purchase'), (t) => t.mid),
  proceeds: sum(pricedTx.filter((t) => t.type === 'sale'), (t) => t.mid),
  pnl: pnlOf(pricedTx, (t) => t.mid),
  best: pnlOf(pricedTx, bestPick),
  worst: pnlOf(pricedTx, worstPick),
  skippedTickers: [...tickers.keys()].filter((t) => !prices.has(t)).length,
};

const daily = new Map();
for (const t of tx) {
  if (!t.type || t.type === 'exchange') continue;
  const d = daily.get(t.date) || { date: t.date, buy: 0, sell: 0, buyLow: 0, buyHigh: 0, sellLow: 0, sellHigh: 0, n: 0 };
  const k = t.type === 'purchase' ? 'buy' : 'sell';
  d[k] += t.mid; d[k + 'Low'] += t.low; d[k + 'High'] += t.hi; d.n++;
  daily.set(t.date, d);
}

const byTicker = new Map();
for (const t of tx) {
  if (!t.ticker) continue;
  const a = byTicker.get(t.ticker) || { ...tickers.get(t.ticker), buy: 0, sell: 0, n: 0, pnl: 0, pnlBase: 0, first: t.date, last: t.date };
  if (t.type === 'purchase') a.buy += t.mid;
  if (t.type === 'sale') a.sell += t.mid;
  if (t.ret != null) { a.pnl += t.ret * t.mid; a.pnlBase += t.mid; }
  a.n++; a.last = t.date;
  byTicker.set(t.ticker, a);
}
const holdings = [...byTicker.values()].map((a) => ({
  t: a.ticker, name: a.name, sector: a.sector, buy: a.buy, sell: a.sell, net: a.buy - a.sell, n: a.n,
  pnl: prices.has(a.ticker) ? Math.round(a.pnl) : null, first: a.first, last: a.last,
  price: prices.get(a.ticker)?.at(-1)?.[1] ?? null,
}));

const assetClasses = new Map();
for (const t of tx) {
  const a = assetClasses.get(t.asset) || { asset: t.asset, buy: 0, sell: 0, n: 0 };
  if (t.type === 'purchase') a.buy += t.mid;
  if (t.type === 'sale') a.sell += t.mid;
  a.n++;
  assetClasses.set(t.asset, a);
}

const filings = manifest.map((f) => {
  const own = tx.filter((t) => t.filing === f.id);
  return {
    id: f.id, label: f.label, filed: f.filed, url: f.url, rows: f.rows, status: f.status, problems: f.problems || [],
    from: own[0]?.date ?? null, to: own.at(-1)?.date ?? null,
  };
});

const summary = {
  generatedAt: new Date().toISOString(),
  totals: {
    transactions: tx.length, buys: buys.length, sells: sells.length, unknownType: tx.filter((t) => !t.type).length,
    buyVolume: sum(buys, (t) => t.mid), sellVolume: sum(sells, (t) => t.mid),
    buyLow: sum(buys, (t) => t.low), buyHigh: sum(buys, (t) => t.hi), sellLow: sum(sells, (t) => t.low), sellHigh: sum(sells, (t) => t.hi),
    tickers: tickers.size, from: tx[0]?.date, to: tx.at(-1)?.date,
  },
  portfolio,
  filings,
  assetClasses: [...assetClasses.values()].sort((a, b) => b.buy + b.sell - a.buy - a.sell),
  daily: [...daily.values()],
  holdings: holdings.sort((a, b) => b.buy + b.sell - a.buy - a.sell),
};

// ---------- 5b. events vs. trading ----------
// For each curated event: the account's disclosed trades in the related securities in the 30 days
// before, on the day, and in the 30 days after, compared with that security's normal 30-day volume
// over the whole disclosure period; plus the price move after the event.
const DAYMS = 86400000;
const WINDOW = 30;
const addD = (d, n) => new Date(Date.parse(d) + n * DAYMS).toISOString().slice(0, 10);
const coverFrom = tx[0]?.date, coverTo = tx.at(-1)?.date;
const periodWindows = Math.max(1, (Date.parse(coverTo) - Date.parse(coverFrom)) / DAYMS / WINDOW);
const typed = (list) => list.filter((t) => t.type === 'purchase' || t.type === 'sale');
function windowStats(list, date) {
  const pick = (from, to) => {
    const w = typed(list).filter((t) => t.date >= from && t.date <= to);
    const buy = w.filter((t) => t.type === 'purchase'), sell = w.filter((t) => t.type === 'sale');
    return { n: w.length, buy: Math.round(sum(buy, (t) => t.mid)), sell: Math.round(sum(sell, (t) => t.mid)), buyN: buy.length, sellN: sell.length };
  };
  return { before: pick(addD(date, -WINDOW), addD(date, -1)), onDay: pick(date, date), after: pick(addD(date, 1), addD(date, WINDOW)) };
}
function priceMove(series, date) {
  if (!series?.length) return null;
  const i0 = series.findLastIndex(([d]) => d < date); // last close before the event
  if (i0 < 0) return null;
  const p0 = series[i0][1];
  const at = (k) => (series[i0 + k] ? +(series[i0 + k][1] / p0 - 1).toFixed(4) : null);
  return { base: series[i0][0], d1: at(1), d5: at(5), d20: at(20) };
}
const byTickerTx = new Map();
for (const t of tx) if (t.ticker) (byTickerTx.get(t.ticker) || byTickerTx.set(t.ticker, []).get(t.ticker)).push(t);
const allVol = sum(typed(tx), (t) => t.mid);
const events = eventList.map((e) => {
  const related = e.tickers.map((sym) => {
    const list = byTickerTx.get(sym) || [];
    const w = windowStats(list, e.date);
    const normal = sum(typed(list), (t) => t.mid) / periodWindows; // average 30-day volume
    const near = typed(list)
      .filter((t) => Math.abs(Date.parse(t.date) - Date.parse(e.date)) <= WINDOW * DAYMS)
      .map((t) => [t.date, t.type === 'purchase' ? 'B' : 'S', t.low, t.high, Math.round((Date.parse(t.date) - Date.parse(e.date)) / DAYMS)])
      .sort((a, b) => Math.abs(a[4]) - Math.abs(b[4]) || a[0].localeCompare(b[0]));
    return {
      t: sym, held: byTicker.has(sym), name: tickers.get(sym)?.name || resolver.info(sym)?.name?.replace(/ - .*$/, '') || sym,
      ...w, normal: Math.round(normal), ratio: normal ? +((w.before.buy + w.before.sell + w.onDay.buy + w.onDay.sell) / normal).toFixed(2) : null,
      move: priceMove(prices.get(sym), e.date), near: near.slice(0, 12), nearCount: near.length,
    };
  });
  const market = e.market ? { ...windowStats(tx, e.date), normal: Math.round(allVol / periodWindows), move: priceMove(prices.get('SPY'), e.date) } : null;
  const coverage = e.date > coverTo ? 'none' : addD(e.date, WINDOW) > coverTo ? 'partial' : 'full';
  return { ...e, related, market, coverage };
});
console.log(`events: ${events.length}, with trades in related tickers within ±${WINDOW}d: ${events.filter((e) => e.related.some((r) => r.nearCount)).length}`);

// ---------- 6. write ----------
fs.rmSync(OUT, { recursive: true, force: true });
saveJSON(path.join(OUT, 'events.json'), { window: WINDOW, coverFrom, coverTo, events }, false);
saveJSON(path.join(OUT, 'summary.json'), summary, false);
// every transaction, compact: [date, type, low, high, ticker, description index, filing index, asset index]
const descs = [...new Set(tx.map((t) => t.description))];
const descIdx = new Map(descs.map((d, i) => [d, i]));
const filingIdx = new Map(manifest.map((f, i) => [f.id, i]));
const assets = [...assetClasses.keys()];
saveJSON(path.join(OUT, 'transactions.json'), {
  fields: ['date', 'type', 'low', 'high', 'ticker', 'desc', 'filing', 'asset'],
  descs, assets,
  rows: tx.map((t) => [t.date, t.type === 'purchase' ? 'B' : t.type === 'sale' ? 'S' : t.type === 'exchange' ? 'X' : '?', t.low, t.high, t.ticker || null, descIdx.get(t.description), filingIdx.get(t.filing), assets.indexOf(t.asset)]),
}, false);
for (const [sym, a] of byTicker) {
  const list = tx.filter((t) => t.ticker === sym);
  const s = prices.get(sym) || [];
  const start = new Date(Date.parse(list[0].date) - 60 * 86400000).toISOString().slice(0, 10);
  saveJSON(path.join(OUT, 'stocks', `${sym}.json`), {
    t: sym, name: a.name, sector: a.sector,
    tx: list.map((t) => [t.date, t.type === 'purchase' ? 'B' : t.type === 'sale' ? 'S' : '?', t.low, t.high, t.description, t.px ?? null, t.ret != null ? Math.round(t.ret * t.mid) : null, filingIdx.get(t.filing)]),
    prices: s.filter(([d]) => d >= start),
    events: events.filter((e) => e.tickers.includes(sym)).map((e) => {
      const r = e.related.find((x) => x.t === sym);
      return { id: e.id, date: e.date, title: e.title, category: e.category, summary: e.summary, sources: e.sources, coverage: e.coverage, auto: !!e.auto, before: r.before, onDay: r.onDay, after: r.after, ratio: r.ratio, move: r.move };
    }),
  }, false);
}
console.log(`wrote ${OUT}: ${byTicker.size} stock files; portfolio est. P&L ${Math.round(portfolio.pnl).toLocaleString()} (best ${Math.round(portfolio.best).toLocaleString()}, worst ${Math.round(portfolio.worst).toLocaleString()})`);
