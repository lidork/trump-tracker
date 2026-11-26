// Daily closing prices from Yahoo Finance's public chart endpoint, cached per ticker in data/prices/.
import fs from 'node:fs';
import path from 'node:path';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const yahooSymbol = (t) => t.replace(/\./g, '-');
const DAY = 86400;

async function fetchChart(ticker, fromSec) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(ticker))}?period1=${fromSec}&period2=${Math.floor(Date.now() / 1000) + DAY}&interval=1d&events=split`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 2000 * (attempt + 1))); continue; }
    if (!res.ok) return null;
    const j = await res.json();
    const r = j.chart?.result?.[0];
    if (!r?.timestamp) return null;
    const q = r.indicators.quote[0];
    const adj = r.indicators.adjclose?.[0]?.adjclose;
    const out = [];
    r.timestamp.forEach((ts, i) => {
      const c = q.close[i];
      if (c == null) return;
      const d = new Date((ts + (r.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10);
      out.push([d, +c.toFixed(4)]);
    });
    return { name: r.meta.longName || r.meta.shortName, type: r.meta.instrumentType, series: out };
  }
  return null;
}

/** Update the cache for one ticker. Returns {dates, close} or null when no data. */
export async function updatePrices(dir, ticker, since) {
  const file = path.join(dir, `${ticker}.json`);
  const cached = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (cached?.missing && Date.now() - Date.parse(cached.checked) < 7 * DAY * 1000) return null; // retry weekly
  const lastDate = cached?.series?.at(-1)?.[0];
  const today = new Date().toISOString().slice(0, 10);
  if (lastDate === today) return cached;
  const from = lastDate && lastDate <= since ? Date.parse(lastDate) / 1000 - 7 * DAY : Date.parse(since) / 1000;
  const fresh = await fetchChart(ticker, Math.floor(from));
  if (!fresh) {
    if (!cached) fs.writeFileSync(file, JSON.stringify({ ticker, missing: true, checked: today }));
    return cached?.series ? cached : null;
  }
  // a split rewrites history, so refetch fully if overlapping closes disagree
  const merged = new Map((cached?.series || []).map(([d, c]) => [d, c]));
  let conflict = false;
  for (const [d, c] of fresh.series) {
    if (merged.has(d) && Math.abs(merged.get(d) - c) / c > 0.02) conflict = true;
    merged.set(d, c);
  }
  let series = [...merged.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (conflict && lastDate) {
    const full = await fetchChart(ticker, Math.floor(Date.parse(since) / 1000));
    if (full) series = full.series;
  }
  const out = { ticker, name: fresh.name, type: fresh.type, series };
  fs.writeFileSync(file, JSON.stringify(out));
  return out;
}

/** Close on or before the given date. */
export function closeOn(series, date) {
  let lo = 0, hi = series.length - 1, ans = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid][0] <= date) { ans = series[mid][1]; lo = mid + 1; } else hi = mid - 1;
  }
  return ans ?? (series.length && series[0][0] <= addDays(date, 5) ? series[0][1] : null);
}
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; await fn(items[k], k); }
  }));
}
