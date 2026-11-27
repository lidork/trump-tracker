# Optional upgrade: automatic Timeline event discovery

**Status: built and tested with sample data, switched off.** Not called by any workflow. Never run
against the real API.

## What it does

`scripts/discover-events.mjs` finds new presidential actions for the Timeline so they don't have to
be researched by hand:

1. Reads presidential documents (executive orders, proclamations, memoranda) for the window from the
   Federal Register API (free, no key). Ceremonial proclamations ("National … Month") are filtered out.
2. Sends one request to Claude (`claude-opus-5-5`, effort `high`, web search with up to 20 searches)
   with the Federal Register list, the existing events (to avoid repeats) and the 150 most-traded
   holdings. Claude searches the news and calls a `record_events` tool with events in the same format
   as `data/events.json`.
3. Checks every proposal in code before saving. An event is dropped if:
   - its date is outside the window;
   - its category isn't one of the fixed list;
   - none of its source URLs actually appeared in the web-search results or the Federal Register list
     (stops invented links);
   - it has no real ticker (checked against `data/reference/securities.json`) and isn't market-wide;
   - it duplicates an existing event (same source URL, or similar title within 3 days);
   - its id is in `data/events-rejected.json`.
   Unknown tickers are removed from otherwise valid events.
4. Appends accepted events to `data/events.json` with `"auto": true` (the site shows an
   "Added automatically" tag), writes `data/events-state.json` (last window), and writes
   `.discover-issue.md`, a review checklist for a GitHub issue.

The script also enables the API's server-side refusal fallback (`fallbacks: "default"`), so a request
declined by a safety classifier is retried on another model.

## Why it's off

Disclosures arrive irregularly (OGE posted reports anywhere from 1 to 7 weeks apart), so a fixed weekly
cadence would spend money in weeks where nothing new can be compared. Events also only matter once the
trades around them are disclosed.

**Better trigger when re-enabling:** run discovery when `scripts/update.mjs` reports a new filing, with
the window set to the trade dates that filing covers (from `public/data/summary.json` → `filings[].from/to`).
That ties the cost to new data. The script already accepts `--since=YYYY-MM-DD`; adding an `--until`
would complete this.

## Turning it on

1. Create an API key at console.anthropic.com and add it as a repository secret named
   `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions), or run in your own terminal:
   `gh secret set ANTHROPIC_API_KEY --repo lidork/trump-tracker`
2. Add these steps to `.github/workflows/update.yml` right after "Build site data", where the comment
   marks the spot:

   ```yaml
         - name: Find new presidential actions
           continue-on-error: true
           env:
             ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
           run: node scripts/discover-events.mjs

         - name: Rebuild site data with new events
           if: hashFiles('.discover-issue.md') != ''
           run: node scripts/build.mjs --no-prices
   ```

3. In the "Commit new filings" step, also commit the events:

   ```yaml
             git add data/filings data/filings.json data/reference data/events.json
             if [ -f data/events-state.json ]; then git add data/events-state.json; fi
   ```

4. After the commit step, open a review issue:

   ```yaml
         - name: Open an issue to review new timeline events
           if: hashFiles('.discover-issue.md') != ''
           env:
             GH_TOKEN: ${{ github.token }}
           run: gh issue create --title "New timeline events to review ($(date -u +%Y-%m-%d))" --body-file .discover-issue.md
   ```

5. Optionally restore the sentence on the Method page (`src/pages/About.jsx`) explaining that some events
   are found automatically.

As written, the script only does work if 6+ days have passed since `lastRun` in
`data/events-state.json`; pass `--force` to run anyway.

## Reviewing and removing events

- To keep an event and drop the tag, delete its `"auto": true`.
- To remove one, delete it from `data/events.json` and add its `id` and source URLs to
  `data/events-rejected.json`, so it is never proposed again.

## Testing without an API key

```sh
DISCOVER_MOCK=mock.json node scripts/discover-events.mjs --force --dry-run --since=2026-11-13
```

`mock.json` is `{ "events": [ ...proposed events... ], "seenUrls": [ ...URLs "found" by search... ] }`.
`--dry-run` prints what would be added or dropped without writing files.

## Cost

Not measured. Estimate: one request per run with up to 20 searches ($10 per 1,000 searches) plus
input/output tokens at Opus 5.5 rates ($4 / $20 per million), roughly $1 per run. Measure the first
real run's `usage` before relying on this.
