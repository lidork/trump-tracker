# Devlog

## 2026-11-26: from a frozen copy to a self-updating tracker

**Starting point.** The goal was to duplicate trump-portfolio.vercel.app and keep it current. Looking
inside it showed it was a static React app with all data compiled into one 1.8 MB bundle, taken from a
single OGE filing (May 8, 2026) with prices frozen at May 14. OGE had posted six newer reports since.
So instead of copying it, the plan became: parse every filing ourselves and rebuild daily.

**Hosting.** The first idea was Vercel. A browser-only app fetching OGE directly doesn't work: OGE
sends no CORS headers, a single filing is up to 27 MB, and parsing in every visitor's browser would be
slow. So the parsing happens once, in a scheduled job, and the site loads small JSON files. That makes
any static host enough; GitHub Pages was chosen since the job runs on GitHub Actions anyway.

**The PDFs are scans.** All 21 filings are scanned paper forms. 20 have a rough OCR text layer
(`ourchaso`, `9/2312026`, `$` read as `5`); one (Aug 20, 2026, 34 pages) has none.
- Built a parser that works from text positions: date column first, then type, amount and
  description, with repairs for the common OCR patterns. Row counts matched the forms' own row
  numbers (e.g. the big May report: 3,642 rows, the same count as the original site).
- Unreadable type cells (about 6%) were re-read by cropping that cell and running tesseract, bringing
  unknown types down to 1.4%.
- Tesseract on whole scanned pages failed: scrambled word order, then garbled amounts even after
  finding the table grid, erasing lines, whitelisting characters and trying several crops (at best 9 of
  33 amounts right). A grid-OCR fallback was kept for future scanned filings (they get flagged), and
  the Aug 20 filing was transcribed by hand from page images instead: 1,051 rows.
- Dates far from both neighbours (trades come in batches) are replaced by the neighbours' date and
  marked approximate.

**Ticker matching.** About 5,600 unique descriptions, many damaged (`NETFLIXINC`, `MO OD YS`,
`FIDELITY NATL INFORMATIO`, `COM INC AMAZON`). The matcher strips broker noise, expands abbreviations,
folds look-alike characters, tries word rotations, and treats truncated names as prefixes. Bonds are
detected and grouped. Coverage went from 36% of volume to 53% matched plus 42% bonds; manual overrides
handle listings with odd names (Sempra listed as "DBA Sempra", PG&E as "Pacific Gas & Electric") and
ticker changes (Marsh McLennan → MRSH).
- The Nasdaq symbol directory started returning a bot-check page mid-session, so the listings are
  committed and refreshed opportunistically.
- Scripted edits through a shell heredoc silently ate regex backslashes twice (`\b` became a backspace
  character). Fixed by splicing exact lines from a file; regex edits are now done with the editor.

**Prices and estimates.** Yahoo Finance chart API per ticker, cached. Estimated gain/loss compares each
trade with the latest close, with best/worst cases from the range ends.

**Repo size decision.** Prices (14 MB) and generated site data (10 MB) change every day; committing them
would grow the repo by gigabytes a year. They live in the Actions cache and the Pages artifact; git only
changes when a new filing arrives.

**Dashboard.** Vite + React + Recharts with its own design (not the original's): KPIs, weekly/daily
activity chart, sector heatmap (treemap), leaderboard, asset mix, estimated gain/loss, per-stock pages
with price chart and trade markers, transactions search, filings list, method page.

**Deploy.**
- First workflow run (3 minutes) found the scanned filing, OCR'd it, committed the rows, and opened
  issue #1 automatically, confirming the review path. The hand transcription replaced it, and the issue
  was closed.
- `lidorkalfon.com` is a separate portfolio site on GitHub Pages behind Cloudflare. To avoid touching
  it, the tracker went on `trump.lidorkalfon.com`; the DNS record was added in Cloudflare (DNS only).

**Checked:** "Nov 1 report missing?" No: the file named 11.01.2026 is the report signed Nov 1 and
filed Nov 9, covering Sep 1–24 trades. All 751 rows are in.

## 2026-11-27: HTTPS, deep links, timeline

**HTTPS.** GitHub hadn't issued a certificate 30 minutes after DNS went live (the custom domain had been
set before the DNS record existed). No CAA record was blocking it; removing and re-adding the custom
domain got it approved immediately. Enforced HTTPS after the certificate reached all edge servers.

**Deep links returned 404.** Pages has no rewrites, so `/stock/AAPL` was served by `404.html` with a 404
status. The page worked, but search engines would see "not found". The build now writes a real
`index.html` per route (1,248 pages) with page-specific titles.

**Deploys had been failing silently.** Two pushes failed at `deploy-pages@v4`: "No artifacts named
github-pages", although the upload succeeded and GitHub's status page was green. The pinned Pages actions
were two majors behind; updating all actions to current majors fixed it.

**Timeline of presidential actions.**
- Researched about 40 actions with reputable sources (AP/PBS, Fortune, Axios, CBS, White House, Federal
  Register…): tariffs, executive orders, government stakes (Intel, MP Materials, Lithium Americas,
  Trilogy, quantum firms), drug-pricing deals, contract awards, the Iran war, statements about companies.
  Summaries are written for the site; every entry links to its sources.
- The build compares each event with the trades in the related tickers (30 days before / same day / after,
  vs. the account's usual 30-day volume) and the price move after. Market-wide events use all trading
  and SPY.
- Findings that match outside reporting: a Northrop Grumman sale the same day as the July 20, 2026
  defense-minerals order (about 15× usual activity in the window), a Boeing purchase the same day as the
  June 18, 2026 Navy contract, and heavy IBM buying before the May 21, 2026 quantum stakes.
- Framed neutrally on the page: the accounts trade thousands of securities, so overlaps happen by chance;
  the White House says outside managers run the portfolio.
- Fixed: hash links (`/timeline#event`) didn't scroll on first load (data loaded after the scroll, then
  smooth scrolling was interrupted by the chart resizing).

**Checked:** the OGE index lists exactly 21 transaction reports, all included. Outside totals of
21,000–28,700 trades must count something else.

**Automatic event discovery: built, then switched off.** Built a weekly step: Federal Register presidential
documents plus Claude Opus 5.5 with web search, with code checks (dates in window, real tickers, source
URLs that must come from the search results, duplicate detection), an "Added automatically" tag and a
review issue. Tested with sample data (invented links, duplicates, bad dates, fake tickers all caught).
Switched off before first use, since disclosures arrive irregularly and a weekly cadence doesn't fit;
documented as an optional upgrade in `docs/upgrades/event-discovery.md`, with the suggestion to trigger
it from new filings instead.

## 2026-12-07: intermittent deploy failures

The Dec 7 scheduled run failed at `deploy-pages`: "No artifacts named github-pages were found". The
log showed the artifact finalized at 03:40:34.40 and the deploy step listing artifacts 0.2 seconds
later and finding none, so GitHub's artifact list lags the upload sometimes (the same error as on
Nov 27, which a version bump only appeared to fix). The deploy step now retries once after 30 seconds.
The Nov 29 failure was unrelated: GitHub never started a job for that run (no jobs, no logs).
Neither failure lost data; each skipped only that day's price refresh. (The Dec 3 "update filings"
commit was the weekly refresh of the listings file, which succeeded from GitHub for once. OGE has posted
no report since Nov 9.)
