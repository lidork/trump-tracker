// Weekly: find new presidential actions that moved specific companies or the market, and add them
// to data/events.json (tagged auto: true) for the Timeline.
//
// 1. Official documents (executive orders, proclamations, memoranda) from the Federal Register API.
// 2. Claude (with web search) reviews those plus the week's news and records qualifying events.
// 3. Everything Claude returns is checked here: dates inside the window, real tickers, source URLs
//    that actually appeared in the search results or the Federal Register list, no duplicates.
//
// Usage: node scripts/discover-events.mjs [--force] [--since=YYYY-MM-DD] [--dry-run]
// Needs ANTHROPIC_API_KEY; without it the step is skipped.
import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { loadJSON, saveJSON } from './lib/securities.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const EVENTS = path.join(DATA, 'events.json');
const STATE = path.join(DATA, 'events-state.json');
const REJECTED = path.join(DATA, 'events-rejected.json');
const REPORT = path.join(ROOT, '.discover-report.json');
const MODEL = 'claude-opus-5-5';
const CATEGORIES = ['Executive order', 'Tariffs & trade', 'Government stake', 'Corporate deal', 'Contract award', 'Statement', 'Regulation', 'Legislation', 'Geopolitics', 'Monetary policy'];
const DAY = 86400000;

const args = process.argv.slice(2);
const force = args.includes('--force');
const dryRun = args.includes('--dry-run');
const sinceArg = args.find((a) => a.startsWith('--since='))?.split('=')[1];
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const today = iso(Date.now());

const state = loadJSON(STATE, {});
fs.writeFileSync(REPORT, JSON.stringify({ added: [] }));

// test mode: DISCOVER_MOCK=file.json with {events, seenUrls} stands in for the model's answer
const mock = process.env.DISCOVER_MOCK ? JSON.parse(fs.readFileSync(process.env.DISCOVER_MOCK, 'utf8')) : null;
if (!mock && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
  console.log('::warning::ANTHROPIC_API_KEY is not set; skipping event discovery');
  process.exit(0);
}
if (!force && state.lastRun && Date.now() - Date.parse(state.lastRun) < 6 * DAY) {
  console.log(`event discovery ran on ${state.lastRun}; next run due a week later`);
  process.exit(0);
}

// window: from the end of the last window (or two weeks back), at most 45 days
let start = sinceArg || state.windowEnd || iso(Date.now() - 14 * DAY);
if (Date.parse(today) - Date.parse(start) > 45 * DAY) start = iso(Date.now() - 45 * DAY);
console.log(`looking for events from ${start} to ${today}`);

// ---------- 1. official documents ----------
async function federalRegister() {
  const q = new URLSearchParams({ 'conditions[type][]': 'PRESDOCU', 'conditions[publication_date][gte]': start, per_page: '100', order: 'newest' });
  for (const f of ['title', 'publication_date', 'signing_date', 'html_url', 'subtype', 'executive_order_number', 'abstract']) q.append('fields[]', f);
  const res = await fetch(`https://www.federalregister.gov/api/v1/documents.json?${q}`);
  if (!res.ok) throw new Error(`Federal Register ${res.status}`);
  const j = await res.json();
  return (j.results || []).filter((d) => !/^(National|World|International) .*(Month|Week|Day)|Day, 20\d\d$|Week, 20\d\d$|Month, 20\d\d$/.test(d.title));
}
let docs = [];
try { docs = await federalRegister(); } catch (e) { console.log(`::warning::${e.message}`); }
console.log(`Federal Register: ${docs.length} presidential documents (ceremonial proclamations removed)`);

// ---------- context for the model ----------
const eventsFile = loadJSON(EVENTS, { events: [] });
const rejected = loadJSON(REJECTED, { ids: [], urls: [] });
const recentEvents = eventsFile.events.filter((e) => Date.parse(e.date) > Date.parse(start) - 60 * DAY);
const summary = loadJSON(path.join(ROOT, 'public', 'data', 'summary.json'), null);
const topHoldings = summary ? summary.holdings.slice(0, 150).map((h) => h.t) : [];
const symbols = new Set(loadJSON(path.join(DATA, 'reference', 'securities.json'), []).map((s) => s.symbol));

const SYSTEM = `You research presidential actions for a public website that compares the U.S. President's disclosed securities trades with the President's own actions. Accuracy and neutrality matter more than coverage.

An event qualifies only if it is an action or public statement by the President or the administration (executive order, proclamation, tariff decision, trade deal, government equity stake, deal announced with a company, major federal contract award, regulation, signed legislation, geopolitical/military decision, or a statement by the President about a specific company or the market) AND news coverage ties it to the stock price or business of specific publicly traded companies, or it moved the broad market. Routine or ceremonial actions do not qualify.

Rules:
- Only events dated within the requested window.
- Write the title (max ~10 words) and a 2-3 sentence summary in your own words: what happened, which companies were affected and how markets reacted, if reported. Neutral tone; no speculation about motives or wrongdoing. Never copy sentences from articles.
- tickers: U.S.-listed ticker symbols of the companies directly named or affected (max 8). Empty if market-wide; set market=true for market-wide events.
- sources: 1-3 pages you actually found with web search (or the Federal Register URLs provided). Use the exact URL as returned. Prefer established news organizations and official .gov pages.
- Skip anything already in the existing-events list.
- If nothing qualifies, record an empty list. Quality over quantity: typically 0-5 events per week.`;

const userMsg = `Window: ${start} to ${today}.

Federal Register presidential documents published in the window (official sources you may cite):
${docs.map((d) => `- ${d.signing_date || d.publication_date} | ${d.subtype || ''} | ${d.title}${d.executive_order_number ? ` (EO ${d.executive_order_number})` : ''} | ${d.html_url}`).join('\n') || '(none)'}

Existing events (do not repeat):
${recentEvents.map((e) => `- ${e.date} ${e.title}`).join('\n') || '(none)'}

Securities the President's accounts trade most (relevant, but not required): ${topHoldings.join(', ') || '(unknown)'}

Search the news for qualifying presidential actions in the window (for example: tariffs, executive orders affecting industries, government stakes or deals with companies, contract awards, presidential statements about companies, policy moves that moved stocks). Check the Federal Register documents above for any with market impact. Then call record_events once with everything that qualifies.`;

const recordTool = {
  name: 'record_events',
  description: 'Record the qualifying events found for the window. Call exactly once, with an empty list if nothing qualifies.',
  eager_input_streaming: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['events'],
    properties: {
      events: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['date', 'category', 'title', 'summary', 'tickers', 'market', 'sources'],
          properties: {
            date: { type: 'string', description: 'YYYY-MM-DD, the day the action or statement happened' },
            category: { type: 'string', enum: CATEGORIES },
            title: { type: 'string' },
            summary: { type: 'string' },
            tickers: { type: 'array', items: { type: 'string' } },
            market: { type: 'boolean' },
            sources: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['publisher', 'title', 'url'],
                properties: { publisher: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' } },
              },
            },
          },
        },
      },
    },
  },
};

// ---------- 2. ask Claude ----------
const messages = [{ role: 'user', content: userMsg }];
const seenUrls = new Set(docs.map((d) => d.html_url));
let recorded = mock ? { events: mock.events } : null;
if (mock) for (const u of mock.seenUrls || []) seenUrls.add(u);
const client = mock ? null : new Anthropic();
let nudged = false;
for (let turn = 0; turn < 8 && !recorded; turn++) {
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // if a request is declined by safety classifiers, the API retries on a fallback model
    output_config: { effort: 'high' },
    system: SYSTEM,
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 20 }, recordTool],
    messages,
  });
  const msg = await stream.finalMessage();
  for (const b of msg.content) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.url) seenUrls.add(r.url);
  }
  if (msg.stop_reason === 'refusal') throw new Error(`model declined: ${JSON.stringify(msg.stop_details)}`);
  if (msg.stop_reason === 'max_tokens') throw new Error('response hit max_tokens');
  const call = msg.content.find((b) => b.type === 'tool_use' && b.name === 'record_events');
  if (call) { recorded = call.input; break; }
  messages.push({ role: 'assistant', content: msg.content });
  if (msg.stop_reason === 'pause_turn') continue; // long server-side search turn: resend to continue
  if (nudged) break;
  nudged = true;
  messages.push({ role: 'user', content: 'Please call record_events now with what you found (an empty list is fine).' });
}
if (!recorded || !Array.isArray(recorded.events)) throw new Error('model did not record any result');
console.log(`model proposed ${recorded.events.length} event(s); ${seenUrls.size} URLs seen in search results`);

// ---------- 3. validate ----------
const norm = (u) => { try { const x = new URL(u); x.hash = ''; for (const k of [...x.searchParams.keys()]) if (/^utm_|^ref$|^src$/.test(k)) x.searchParams.delete(k); return x.toString().replace(/\/$/, ''); } catch { return null; } };
const seen = new Set([...seenUrls].map(norm).filter(Boolean));
const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3));
const similar = (a, b) => { const A = words(a), B = words(b); const inter = [...A].filter((w) => B.has(w)).length; return inter / Math.max(1, Math.min(A.size, B.size)); };
const existingUrls = new Set(eventsFile.events.flatMap((e) => e.sources.map((s) => norm(s.url))));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

const accepted = [], dropped = [];
for (const e of recorded.events) {
  const why = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date) || e.date < iso(Date.parse(start) - 3 * DAY) || e.date > today) why.push(`date ${e.date} outside window`);
  if (!CATEGORIES.includes(e.category)) why.push(`category ${e.category}`);
  if (!e.title || e.title.length > 140) why.push('title');
  if (!e.summary || e.summary.length < 60 || e.summary.length > 900) why.push('summary length');
  const sources = (e.sources || []).filter((s) => s.url && seen.has(norm(s.url)) && !rejected.urls.includes(norm(s.url))).slice(0, 3)
    .map((s) => ({ publisher: String(s.publisher).slice(0, 60), title: String(s.title).slice(0, 160), url: s.url }));
  if (!sources.length) why.push('no source URL that appeared in the search results');
  const tickers = [...new Set((e.tickers || []).map((t) => String(t).toUpperCase().replace(/[^A-Z.]/g, '')))].filter((t) => symbols.has(t)).slice(0, 8);
  if (!tickers.length && !e.market) why.push('no valid tickers and not market-wide');
  const dup = [...eventsFile.events, ...accepted].find((x) =>
    (Math.abs(Date.parse(x.date) - Date.parse(e.date)) <= 3 * DAY && similar(x.title, e.title) >= 0.5) ||
    sources.some((s) => existingUrls.has(norm(s.url))));
  if (dup) why.push(`duplicate of "${dup.title}"`);
  const id = `${e.date}-${slug(e.title)}`;
  if (rejected.ids.includes(id)) why.push('previously rejected');
  if (why.length) { dropped.push({ title: e.title, date: e.date, why }); continue; }
  accepted.push({
    id, date: e.date, category: e.category, ...(e.market ? { market: true } : {}),
    title: e.title.trim(), summary: e.summary.trim(), tickers, sources,
    auto: true, addedAt: today, model: MODEL,
  });
}
for (const d of dropped) console.log(`  dropped: ${d.date} ${d.title} (${d.why.join('; ')})`);
for (const a of accepted) console.log(`  added:   ${a.date} ${a.title} [${a.tickers.join(', ') || 'market'}]`);

// ---------- 4. save ----------
if (!dryRun) {
  if (accepted.length) {
    eventsFile.events = [...eventsFile.events, ...accepted].sort((a, b) => a.date.localeCompare(b.date));
    fs.writeFileSync(EVENTS, JSON.stringify(eventsFile, null, 2) + '\n');
  }
  saveJSON(STATE, { lastRun: today, windowEnd: today, lastAdded: accepted.length });
}
fs.writeFileSync(REPORT, JSON.stringify({ window: [start, today], added: accepted, dropped }, null, 2));
// review issue for the workflow to open
const ISSUE = path.join(ROOT, '.discover-issue.md');
fs.rmSync(ISSUE, { force: true });
if (accepted.length && !dryRun) {
  fs.writeFileSync(ISSUE, [
    `The weekly discovery step added ${accepted.length} event(s) to the Timeline for ${start} – ${today}. They are live and tagged "Added automatically".`,
    '',
    'Please check each summary against its sources. To remove one, delete it from `data/events.json` and add its `id` (and source URLs) to `data/events-rejected.json` so it is not found again. To keep one and drop the tag, remove its `"auto": true`.',
    '',
    ...accepted.flatMap((e) => [
      `### ${e.date} · ${e.title}`,
      `\`${e.id}\` · ${e.category} · ${e.tickers.length ? e.tickers.join(', ') : 'market-wide'}`,
      '',
      e.summary,
      '',
      e.sources.map((s) => `- [${s.publisher}: ${s.title}](${s.url})`).join('\n'),
      '',
    ]),
    dropped.length ? `<details><summary>${dropped.length} candidate(s) dropped by the checks</summary>\n\n${dropped.map((d) => `- ${d.date} ${d.title}: ${d.why.join('; ')}`).join('\n')}\n</details>` : '',
  ].join('\n'));
}
console.log(`${dryRun ? '[dry run] ' : ''}${accepted.length} event(s) added`);
