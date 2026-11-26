// Maintenance: how much trading volume the ticker matcher covers. `node scripts/check-matching.mjs unres 50` lists the biggest misses (add fixes to data/ticker-overrides.json).
import fs from 'node:fs';
import { Resolver, isBond, loadJSON } from './lib/securities.mjs';
const secs = loadJSON('data/reference/securities.json');
const r = new Resolver(secs, loadJSON('data/ticker-overrides.json', {}));
const agg = new Map();
for (const f of fs.readdirSync('data/filings')) for (const row of JSON.parse(fs.readFileSync('data/filings/' + f))) {
  const a = agg.get(row.description) || { n: 0, vol: 0 };
  a.n++; a.vol += row.low ? (row.low + (row.high || row.low)) / 2 : 0;
  agg.set(row.description, a);
}
let tot = 0, res = 0, bond = 0, nTot = 0, nRes = 0;
const unres = [], fuzzy = [];
for (const [d, a] of agg) {
  tot += a.vol; nTot += a.n;
  if (isBond(d)) { bond += a.vol; continue; }
  const m = r.resolve(d);
  if (m) { res += a.vol; nRes += a.n; if (m.how === 'fuzzy') fuzzy.push([d, m.symbol, r.info(m.symbol)?.name, m.score, a.vol]); }
  else unres.push([d, a.n, a.vol]);
}
console.log(`volume: resolved ${(res / tot * 100).toFixed(1)}% bonds ${(bond / tot * 100).toFixed(1)}% unresolved ${((tot - res - bond) / tot * 100).toFixed(1)}%  | unique unresolved ${unres.length}`);
const mode = process.argv[2];
if (mode === 'unres') unres.sort((a, b) => b[2] - a[2]).slice(0, +process.argv[3] || 60).forEach((u) => console.log(Math.round(u[2] / 1000) + 'k', u[1], JSON.stringify(u[0])));
if (mode === 'fuzzy') fuzzy.sort((a, b) => a[3] - b[3]).slice(0, +process.argv[3] || 60).forEach((u) => console.log(u[3], JSON.stringify(u[0]), '->', u[1], '|', u[2]));
