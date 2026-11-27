# Trump Trades Tracker

A dashboard of President Trump's disclosed securities transactions, built from the OGE Form 278-T
periodic transaction reports the U.S. Office of Government Ethics publishes as PDFs. It checks for
new reports every day and redeploys automatically.

**Live:** https://trump.lidorkalfon.com

## How it stays up to date

A GitHub Actions workflow (`.github/workflows/update.yml`) runs daily at 22:30 UTC:

1. **`scripts/update.mjs`** reads the [OGE index](https://extapps2.oge.gov/201/Presiden.nsf/President%20and%20Vice%20President%20Index?OpenView),
   downloads any new 278-T PDF, and parses it into `data/filings/<id>.json` (listed in `data/filings.json`).
2. **`scripts/build.mjs`** matches descriptions to tickers, updates daily closing prices, and writes
   the site's JSON into `public/data/`.
3. New filing data is committed back to the repo. Filings that couldn't be read reliably open a GitHub issue.
4. The Vite site is built and deployed to GitHub Pages.

Price history and the PDF downloads are kept in the Actions cache, not in git.

## Parsing

The filings are scanned forms. `scripts/lib/parse278t.mjs` reads the PDF's OCR text layer by
column position and repairs common OCR errors in types, dates and amount ranges. Unreadable type
cells are re-checked with tesseract (`scripts/lib/ocr.mjs`). Pages with no text layer fall back
to a grid-based tesseract OCR and the filing is flagged for review.

To fix a filing by hand, edit its `data/filings/<id>.json` and set `"manual": true` on its entry in
`data/filings.json` so the parser never overwrites it.

## Ticker matching

`scripts/lib/securities.mjs` fuzzy-matches descriptions against every US listing
(`data/reference/securities.json`, refreshed weekly when the source allows it). Fixes go in
`data/ticker-overrides.json`; names/sectors for things that aren't exchange-listed go in
`data/ticker-info.json`. `node scripts/check-matching.mjs unres 50` shows the biggest misses.

## Timeline of presidential actions

`data/events.json` is a curated list of tariffs, executive orders, government stakes, company
deals, contract awards and statements, each with a short summary, related tickers and source
links. The build (`scripts/build.mjs`) compares every event with the disclosed trades: activity in
the related tickers 30 days before / same day / 30 days after, versus the account's usual 30-day
volume, plus the price move afterwards. Results feed the Timeline tab and each stock page.
### Automatic discovery (weekly)

`scripts/discover-events.mjs` runs inside the daily workflow but only does work once a week. It
reads the Federal Register's list of presidential documents for the window, then asks Claude
(Opus 5.5 with web search) to find actions that moved specific companies or the market and to
record them in the events format. The script then checks every proposal: the date must fall in the
window, tickers must be real listings, every source URL must be one that actually appeared in the
search results or the Federal Register list, and near-duplicates of existing events are dropped.
Accepted events are added with `"auto": true` (shown as "Added automatically" on the site) and a
GitHub issue lists them for review.

- Needs a repository secret `ANTHROPIC_API_KEY`; without it the step is skipped.
- Run it on demand: Actions → "Update data and deploy" → Run workflow → tick "discover".
- To remove an event, delete it from `data/events.json` and add its `id` and URLs to
  `data/events-rejected.json` so it isn't found again. Remove `"auto": true` to mark it reviewed.
- Test the checks without an API key: `DISCOVER_MOCK=mock.json node scripts/discover-events.mjs --force --dry-run`
  where `mock.json` is `{ "events": [...], "seenUrls": [...] }`.

You can still add events by hand: append an entry (id, date, category, title, summary, tickers,
sources; `market: true` for market-wide events) and push.

## Local development

```sh
npm ci
node scripts/build.mjs      # needs network for prices; add --no-prices to reuse cached ones
npm run dev                 # http://localhost:5173
```

## Caveats

Amounts are disclosed only as ranges; totals use range midpoints. Rows are machine-read and can
contain errors; every row links to its source PDF. Not investment advice; not affiliated with OGE.
