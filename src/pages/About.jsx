export default function About() {
  return (
    <section className="hero prose">
      <h1>How this works</h1>
      <p>
        The President files periodic transaction reports (OGE Form 278-T) listing securities bought or sold in his accounts. The Office of Government Ethics posts them as PDFs on its{' '}
        <a href="https://extapps2.oge.gov/201/Presiden.nsf/President%20and%20Vice%20President%20Index?OpenView" target="_blank" rel="noreferrer">public index</a>.
        This site checks that index every day and adds any new report.
      </p>
      <h2>Reading the PDFs</h2>
      <p>
        The reports are scanned paper forms. Most include a text layer produced by OCR, which is read by column position and cleaned up
        (for example <code>ourchaso</code> → purchase, <code>9/2312026</code> → 9/23/2026). Cells that can't be read are re-checked with our own OCR. Pages with no text layer at all are flagged for manual review.
        Rows can still contain errors — every row links back to the original PDF.
      </p>
      <h2>Identifying securities</h2>
      <p>
        Descriptions such as <code>FIDELITY NATL INFORMATIO</code> are matched to exchange listings by fuzzy name matching that tolerates OCR damage and broker abbreviations, plus a small list of manual corrections.
        Municipal and corporate bonds have no ticker and are grouped as asset classes. Rows that can't be matched confidently are kept as “Unidentified”.
      </p>
      <h2>Dollar amounts</h2>
      <p>
        Filers only report a value range (e.g. $15,001 – $50,000). Totals use each range's midpoint, and the minimum and maximum are shown where useful.
      </p>
      <h2>Estimated gain or loss</h2>
      <p>
        For each stock or ETF trade, the price on the trade date is compared with the latest close. A purchase gains when the price has risen since; a sale “gains” when the price has fallen since
        (a loss avoided). These are summed at the midpoint value, and again at the most and least favourable ends of each range for the best and worst case.
        It is not the account's actual return: share counts, fees, dividends and positions held before the first report are unknown.
      </p>
      <h2>The timeline</h2>
      <p>
        The timeline lists presidential actions that affected specific companies or the whole market: tariffs, executive orders, government equity stakes, deals with companies,
        major contracts and public statements. Each entry is summarized here and links to the original reporting. For every security it names, the site counts the account's
        disclosed trades in the 30 days before, on the day, and in the 30 days after, and compares the first two with the account's average 30-day volume in that
        security over the whole disclosure period (“vs. usual”). It also shows the security's price change over the next five trading days.
        Market-wide events are compared with all trading and with the S&amp;P 500. The list is curated, not exhaustive.
      </p>
      <p>
        Each week new events are found automatically: the Federal Register's list of presidential documents and the week's news are reviewed by an AI model (Claude),
        which writes a short summary for anything that affected specific companies or the market. Its proposals are checked by code before publishing (dates, real tickers,
        and source links that must come from the search results), and they are marked “Added automatically” until reviewed. Always check the linked sources.
      </p>
      <h2>Caveats</h2>
      <ul>
        <li>Accounts are managed by third parties; trades are not necessarily directed by the President.</li>
        <li>Some reports are filed late, so recent weeks may fill in later.</li>
        <li>Not investment advice. Not affiliated with OGE or any government agency.</li>
      </ul>
    </section>
  );
}
