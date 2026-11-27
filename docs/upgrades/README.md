# Optional upgrades

Things that are built or designed but not switched on, plus known next steps.

| Upgrade | Status | Notes |
|---|---|---|
| [Automatic Timeline event discovery](event-discovery.md) | Built, off | Claude + web search + Federal Register; needs `ANTHROPIC_API_KEY`. Best triggered by new filings, not weekly. |
| Review the 141 rows with unknown buy/sell type | Not started | In 4 older filings (Dec 19 2025, Mar 3 2026, Apr 24 2026, May 13 2026). Same method as the hand-transcribed Aug 20 2026 filing: read the type column from page images and set `"manual": true`. Clears the "needs review" notice on the dashboard. |
| AI reading of fully scanned filings | Idea | If OGE posts another PDF with no text layer, tesseract can't read its amounts reliably. Claude vision on page images (structured output, row numbers checked for gaps) would replace the hand transcription. |
| Better matching for the last ~5% of volume | Ongoing | `node scripts/check-matching.mjs unres 50` lists the biggest unmatched descriptions; add fixes to `data/ticker-overrides.json`. |
| Timeline correlation statistics | Idea | Compare "vs. usual" ratios around events with random dates to show whether overlaps are more frequent than chance. |
