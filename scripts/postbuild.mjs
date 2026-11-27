// GitHub Pages helpers. Pages has no rewrite rules, so every client-side route gets a real
// index.html (deep links then return 200 instead of the 404.html fallback), each with its own
// <title> and description. Also writes the custom-domain file.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const template = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const summary = JSON.parse(fs.readFileSync(path.join(root, 'public', 'data', 'summary.json'), 'utf8'));

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function page(route, title, description) {
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${esc(description)}" />`);
  const dir = path.join(dist, ...route.split('/').filter(Boolean));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

const SITE = 'Trump Trades Tracker';
page('/transactions', `All transactions · ${SITE}`, 'Every securities transaction on President Trump\'s OGE Form 278-T reports, searchable.');
page('/filings', `Source filings · ${SITE}`, 'The OGE Form 278-T periodic transaction reports this site is built from.');
page('/about', `How this works · ${SITE}`, 'How the filings are read, matched to tickers, and how estimates are calculated.');
page('/timeline', `Timeline · ${SITE}`, 'Presidential actions and announcements alongside trading in the President\'s accounts.');
let n = 4;
for (const h of summary.holdings) {
  page(`/stock/${h.t}`, `${h.t} · ${h.name} · ${SITE}`, `Disclosed trades in ${h.name} (${h.t}) by President Trump's accounts: ${h.n} transactions.`);
  n++;
}
for (const s of new Set(summary.holdings.map((h) => h.sector))) {
  page(`/sector/${s}`, `${s} · ${SITE}`, `President Trump's disclosed trades in ${s}.`);
  n++;
}

fs.copyFileSync(path.join(dist, 'index.html'), path.join(dist, '404.html'));
const domain = process.env.PAGES_DOMAIN ?? 'trump.lidorkalfon.com';
if (domain) fs.writeFileSync(path.join(dist, 'CNAME'), domain + '\n');
fs.writeFileSync(path.join(dist, '.nojekyll'), '');
console.log(`postbuild: ${n} route pages, 404.html, CNAME ${domain || '(none)'}`);
