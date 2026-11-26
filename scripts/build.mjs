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
const priced = [...tickers.keys()].filter((t) => !extraInfo[t]?.noPrice);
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

// ---------- 6. write ----------
fs.rmSync(OUT, { recursive: true, force: true });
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
  }, false);
}
console.log(`wrote ${OUT}: ${byTicker.size} stock files; portfolio est. P&L ${Math.round(portfolio.pnl).toLocaleString()} (best ${Math.round(portfolio.best).toLocaleString()}, worst ${Math.round(portfolio.worst).toLocaleString()})`);
