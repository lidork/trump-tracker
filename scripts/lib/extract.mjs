// Turns a 278-T PDF into clean transaction rows.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePage, parseType, parseDate, parseAmount } from './parse278t.mjs';

export const PARSER_VERSION = 3;

async function pageItems(page) {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  return {
    w: vp.width,
    h: vp.height,
    items: tc.items.filter((i) => i.str.trim()).map((i) => ({ s: i.str, x: i.transform[4], y: vp.height - i.transform[5], w: i.width })),
  };
}

/** Rows from the grid OCR fallback (scanned pages without a text layer). */
async function ocrRows(page, filed) {
  const { ocrTable } = await import('./ocr.mjs'); // heavy; only loaded when needed
  const grid = await ocrTable(page);
  const rows = [];
  for (const cells of grid) {
    if (cells.length < 6) continue;
    const [num, desc, typ, date, notif, amt] = cells.slice(-6);
    const d = parseDate(date, filed);
    if (!d) continue;
    rows.push({
      rowNo: num,
      description: desc.replace(/\s+/g, ' ').trim(),
      typeRaw: typ, type: parseType(typ),
      dateRaw: date, date: d,
      amountRaw: amt, bucket: parseAmount(amt),
      lateNotification: /y/i.test(notif) ? true : /n/i.test(notif) ? false : null,
      source: 'ocr',
    });
  }
  return rows;
}

/**
 * Trades are reported in batches, so a row's date normally matches a neighbour's.
 * Fill missing dates from neighbours, and replace a date that is far from both
 * neighbours when those neighbours agree (an OCR misread). Marks such rows dateApprox.
 */
export function fixDates(rows) {
  const DAY = 86400000;
  const near = (i, dir) => { for (let j = i + dir; j >= 0 && j < rows.length; j += dir) if (rows[j].date && !rows[j].dateApprox) return rows[j].date; return null; };
  rows.forEach((r, i) => {
    const prev = near(i, -1), next = near(i, 1);
    if (!r.date) {
      if (prev || next) { r.date = prev || next; r.dateApprox = true; }
      return;
    }
    if (prev && next && Math.abs(Date.parse(prev) - Date.parse(next)) <= 7 * DAY) {
      const off = Math.min(Math.abs(Date.parse(r.date) - Date.parse(prev)), Math.abs(Date.parse(r.date) - Date.parse(next)));
      if (off > 45 * DAY) { r.date = prev; r.dateApprox = true; }
    }
  });
  return rows;
}

const clean = (s) => s.replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9$&(]+/, '').replace(/[\s\-_.,'"|~•·]+$/, '').trim();

export async function extractFiling(buf, filed, { ocr = true, log = () => {} } = {}) {
  const doc = await getDocument({ data: new Uint8Array(buf), verbosity: 0 }).promise;
  const rows = [];
  let ocrPages = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const items = await pageItems(page);
    const chars = items.items.reduce((n, i) => n + i.s.length, 0);
    let pageRows;
    if (chars < 200 && p > 1) {
      if (!ocr) continue;
      ocrPages++;
      log(`  page ${p}: no text layer, running OCR`);
      pageRows = await ocrRows(page, filed);
    } else {
      pageRows = parsePage(items, filed).map((r) => ({ ...r, source: 'text' }));
      // type cell unreadable in the text layer -> OCR just that cell
      const weak = pageRows.filter((r) => r.date && r.geom && (!r.type || r.typeRaw.replace(/[^A-Za-z0-9]/g, '').length < 3));
      if (ocr && weak.length) {
        const { ocrCells } = await import('./ocr.mjs');
        const texts = await ocrCells(page, weak.map((r) => r.geom), { whitelist: 'purchasePURCHASEsaleSALEexchangeEXCHANGE ' });
        weak.forEach((r, i) => {
          const t = parseType(texts[i]);
          if (t && /rch|ase|sal|xch/i.test(texts[i])) { r.type = t; r.typeRaw = `ocr:${texts[i]}`; }
        });
      }
    }
    for (const r of pageRows) rows.push({ ...r, page: p });
  }
  // drop table-header rows picked up as anchors ("Days Ago  Amount")
  const out = rows.filter((r) => !(!r.bucket && /amount|days?\s*a/i.test(r.amountRaw)) && (r.date || r.bucket));
  fixDates(out);
  return {
    pages: doc.numPages,
    ocrPages,
    rows: out.map((r, i) => ({
      n: i + 1,
      page: r.page,
      description: clean(r.description),
      type: r.type,
      date: r.date,
      ...(r.dateApprox ? { dateApprox: true } : {}),
      low: r.bucket?.low ?? null,
      high: r.bucket ? r.bucket.high : null,
      lateNotification: r.lateNotification,
      source: r.source,
      raw: { type: r.typeRaw, date: r.dateRaw, amount: r.amountRaw },
    })),
  };
}
