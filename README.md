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

Events are added by hand: append an entry (id, date, category, title, summary, tickers, sources;
`market: true` for market-wide events) and push. Automatic discovery with Claude is built but
switched off; see [docs/upgrades/event-discovery.md](docs/upgrades/event-discovery.md).

## Docs

- [docs/HANDOFF.md](docs/HANDOFF.md) — how everything fits together, operations, known issues
- [docs/DEVLOG.md](docs/DEVLOG.md) — what was built and why, in order
- [docs/upgrades/](docs/upgrades/) — optional upgrades that are built or designed but not enabled

## Local development

```sh
npm ci
node scripts/build.mjs      # needs network for prices; add --no-prices to reuse cached ones
npm run dev                 # http://localhost:5173
```

## Caveats

Amounts are disclosed only as ranges; totals use range midpoints. Rows are machine-read and can
contain errors; every row links to its source PDF. Not investment advice; not affiliated with OGE.
