# Handoff: Trump Trades Tracker

_Last updated 2026-11-27._

## What it is

A public dashboard of President Trump's disclosed securities transactions, built from the OGE Form
278-T periodic transaction reports, with a timeline that sets presidential actions against the trades.
It updates itself daily.

- **Live site:** https://trump.lidorkalfon.com
- **Repo:** https://github.com/lidork/trump-tracker (public)
- **Hosting:** GitHub Pages, deployed by GitHub Actions
- **Source data:** [OGE President and Vice President index](https://extapps2.oge.gov/201/Presiden.nsf/President%20and%20Vice%20President%20Index?OpenView)

## Current state

| | |
|---|---|
| Filings | 21 transaction reports (Aug 19 2025 – Nov 9 2026), all that OGE lists |
| Transactions | 11,211 (6,750 buys, 4,320 sells, 141 unknown type) |
| Trade dates | Jan 21 2025 – Sep 24 2026 |
| Identified stocks/ETFs | 1,227 tickers; prices for all but 3 (two money-market funds, EXPI) |
| Volume coverage | 52.8% matched to tickers, 42.4% bonds (no ticker), 4.8% unidentified |
| Timeline | 40 hand-curated events, Mar 2025 – Nov 2026 |
| Deploys | Green; last workflow run succeeded |

Per-report counts match outside reporting (e.g. CNBC: 751 trades in the Sep 2026 report, 517 in Aug).
Some articles cite 21,000–28,700 total trades; OGE lists only these 21 reports, so those totals count
something else.

## How it works

```
OGE index ──► scripts/update.mjs ──► data/filings/<id>.json + data/filings.json   (committed)
                (download PDF, parse)
                                         │
data/reference/securities.json ─┐        ▼
data/ticker-overrides.json ─────┼─► scripts/build.mjs ──► public/data/*.json  (not committed)
data/ticker-info.json ──────────┤   (match tickers, prices,
data/events.json ───────────────┘    aggregates, event windows)
Yahoo Finance prices ──► data/prices/  (Actions cache)
                                         │
                                         ▼
                       vite build + scripts/postbuild.mjs ──► dist/ ──► GitHub Pages
```

### Daily workflow (`.github/workflows/update.yml`)

Runs at 22:30 UTC every day, on every push to `main`, and on demand (Actions → "Update data and
deploy" → Run workflow; tick "reparse" to re-parse filings made by an older parser version).

1. Restore the Actions cache (`data/prices`, `.cache/pdf`).
2. `node scripts/update.mjs`: read the OGE index, download and parse any new 278-T.
3. `node scripts/refresh-reference.mjs`: refresh the US listings list at most weekly. The Nasdaq
   sources often block automated requests; on failure the committed copy is kept (a warning, not an error).
4. `node scripts/build.mjs`: match tickers, update prices, compute everything the site shows.
5. Save the cache; commit new filing data; open a GitHub issue for any filing that needs review.
6. `npm run build` and deploy to Pages.

Typical run: about 1 minute (no new filings). A new filing adds a few minutes; a fully scanned one
adds OCR time.

### Parsing (`scripts/lib/`)

- `oge.mjs`: reads the OGE index (Lotus Domino page) and lists Trump's filings.
- `parse278t.mjs`: the filings are **scanned paper forms** with a rough OCR text layer. Rows are
  found by column position (date column first, then type, amount, description), and common OCR damage
  is repaired: `ourchaso` → purchase, `9/2312026` → 9/23/2026, `$` read as `5`/`S`, amounts snapped to
  the 10 OGE value ranges (edit-distance fallback).
- `extract.mjs`: runs the parser per page. Unreadable type cells are re-read with tesseract on a crop
  of that cell. A page with no text layer falls back to grid OCR (`ocr.mjs`) and the filing is
  flagged. `fixDates()` replaces dates far from both neighbours (trades come in batches) and marks
  them `dateApprox`.
- `securities.mjs`: fuzzy name → ticker matching. Handles merged/split words, OCR look-alikes
  (0/O/D, 1/I/L, 5/S, 8/B), broker abbreviations (NATL, HLDGS, SYS…), truncated names, share classes
  and rotated multi-line descriptions. Bonds are detected and grouped (municipal / corporate).
- `prices.mjs`: Yahoo Finance chart API, cached per ticker; refetches history after splits.

### Site (`src/`)

Vite + React 18 + Recharts, dark/light theme. Pages: Dashboard, Timeline, Transactions, Filings,
Method, per-stock and per-sector. `scripts/postbuild.mjs` writes a real `index.html` for every route
(1,248 pages) so deep links return 200 with their own titles; `404.html` is the fallback for anything else.

### Estimates shown

- Dollar figures use range midpoints; best/worst cases use the range ends.
- "Est. gain/loss": each trade compared with the latest close (a buy gains if the price rose; a sale
  "gains" if it fell afterwards).
- Timeline: for each event and related ticker, trades 30 days before / same day / 30 days after, vs.
  the account's average 30-day volume in that ticker ("N× usual"), and the price move 5 trading days later.

## Domain and hosting

- `lidorkalfon.com` (apex) is the separate portfolio site from the `lidor_portfolio` repo. **Don't
  change that repo or its Pages settings.**
- `trump.lidorkalfon.com`: Cloudflare DNS `CNAME trump → lidork.github.io`, **DNS only** (grey cloud).
  Pages custom domain set on the `trump-tracker` repo; certificate approved (expires 2027-02-24,
  GitHub renews it); "Enforce HTTPS" on.
- If the certificate ever gets stuck again: remove the custom domain in the repo's Pages settings
  and add it back (that's what fixed it on 2026-11-27).
- GitHub Pages caches HTML for about 10 minutes, so a deploy can take that long to show.

## Operations

| Task | How |
|---|---|
| A filing is flagged "needs review" (issue opened) | Check its rows against the PDF; fix `data/filings/<id>.json`; set `"manual": true` on its entry in `data/filings.json` so the parser never overwrites it. |
| A filing has no text layer | Same as above. The Aug 20 2026 filing was transcribed by hand from page images (1,051 rows). |
| A description maps to the wrong ticker or none | Add `"DESCRIPTION AS FILED": "TICKER"` (or `null`) to `data/ticker-overrides.json`. |
| A security isn't exchange-listed (money-market fund etc.) | Add name/sector (and `"noPrice": true`) in `data/ticker-info.json`. |
| A ticker changed (e.g. Marsh McLennan MMC → MRSH) | Point the overrides at the new symbol. |
| See the biggest unmatched descriptions | `node scripts/check-matching.mjs unres 50` |
| Add a Timeline event | Append to `data/events.json` (id, date, category, title, summary, tickers, sources; `market: true` if market-wide) and push. |
| Re-parse everything after a parser change | Bump `PARSER_VERSION` in `scripts/lib/extract.mjs`, then run the workflow with "reparse". Manual filings are never re-parsed. |
| Run locally | `npm ci`, `node scripts/build.mjs` (add `--no-prices` to reuse cached prices), `npm run dev` |

## Known issues and limits

- **141 rows with unknown buy/sell type** in 4 older filings (Dec 19 2025, Mar 3 2026, Apr 24 2026,
  May 13 2026). They're excluded from buy/sell totals, and the dashboard shows a "needs review" note.
- **4.8% of volume unidentified**: mostly badly garbled lines, plus private holdings (e.g. SpaceX).
- **A few dates are approximate** (`dateApprox`, filled from neighbouring rows).
- **Amount totals are estimates**: OGE discloses ranges only.
- **Timeline is curated by hand** and not exhaustive. 2025 events show almost no overlaps because
  that year's trading was mostly bonds.
- **Deploy race on GitHub's side**: occasionally the Pages deploy step can't see the artifact uploaded a
  moment earlier ("No artifacts named github-pages"). The workflow retries the deploy once after
  30 seconds. If a run still fails, re-run it from the Actions tab; nothing is lost, the next daily run
  deploys everything anyway.
- **Deep links redirect** to a trailing slash (`/stock/AAPL` → `/stock/AAPL/`). Harmless.
- **The reference listings refresh** is usually blocked from GitHub's servers; the committed copy
  (Nov 26 2026) is used. New IPOs won't match until it's refreshed from a machine where it works:
  `node scripts/refresh-reference.mjs --force`.

## Optional upgrades

See [docs/upgrades/](upgrades/). Main one: **automatic Timeline event discovery** (Claude + web search
+ Federal Register), built and tested with sample data but switched off. Disclosures arrive
irregularly, so it should be triggered by new filings rather than weekly.

## Credentials and settings

- No secrets are configured in the repo. (`ANTHROPIC_API_KEY` is needed only for the optional
  event discovery.)
- Workflow permissions: contents write (data commits), pages write, id-token write, issues write.
- Git identity in this checkout: `lidork` with the GitHub no-reply email (repo-local config).

## Files

| Path | What |
|---|---|
| `.github/workflows/update.yml` | Daily update + deploy |
| `scripts/update.mjs` | New filings → `data/filings/` |
| `scripts/build.mjs` | Site data → `public/data/` |
| `scripts/postbuild.mjs` | Per-route pages, 404, CNAME |
| `scripts/refresh-reference.mjs` | Weekly listings refresh |
| `scripts/check-matching.mjs` | Matching coverage report |
| `scripts/discover-events.mjs` | Optional upgrade (off) |
| `scripts/lib/*.mjs` | OGE index, parser, OCR, extraction, matching, prices |
| `data/filings.json`, `data/filings/` | Parsed filings (committed) |
| `data/events.json` | Timeline events |
| `data/ticker-overrides.json`, `data/ticker-info.json` | Matching fixes |
| `data/reference/securities.json` | US listings with sectors |
| `src/` | React app |
| `docs/` | This handoff, the devlog, upgrades |
