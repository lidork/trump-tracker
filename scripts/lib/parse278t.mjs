// Parser for OGE Form 278-T (Periodic Transaction Report) PDFs.
// The filings are scanned paper forms with a noisy OCR text layer, so this works from
// positioned text items (x/y on the page) and repairs common OCR mistakes.

export const BUCKETS = [
  { low: 1001, high: 15000 },
  { low: 15001, high: 50000 },
  { low: 50001, high: 100000 },
  { low: 100001, high: 250000 },
  { low: 250001, high: 500000 },
  { low: 500001, high: 1000000 },
  { low: 1000001, high: 5000000 },
  { low: 5000001, high: 25000000 },
  { low: 25000001, high: 50000000 },
  { low: 50000001, high: null }, // "Over $50,000,000"
];

const fmt = (n) => '$' + n.toLocaleString('en-US');
export const bucketLabel = (b) => (b.high ? `${fmt(b.low)} - ${fmt(b.high)}` : `Over ${fmt(b.low - 1)}`);

const DAY = 86400000;

/** Turn OCR'd digits into a clean digit string. */
function ocrDigits(s) {
  return s
    .replace(/[OoDQ]/g, '0')
    .replace(/[lI|!]/g, '1')
    .replace(/[^0-9]/g, '');
}

/** Parse the amount column text into one of the OGE value buckets. */
export function parseAmount(text) {
  const t = text.replace(/\b(Yes|No|Y\s?[eoa][sa]|V[oe][sa]|N\s?[oa])\b/gi, ' ');
  if (/over/i.test(t)) {
    const d = ocrDigits(t);
    if (d.includes('50000000')) return BUCKETS[9];
    if (d.includes('1000000')) return { low: 1000001, high: null }; // spouse/dependent "Over $1,000,000"
  }
  const parts = t.split(/\s*[-–—•·~]\s*/).filter((p) => /\d/.test(p));
  const lows = new Map(BUCKETS.map((b) => [String(b.low), b]));
  const highs = new Map(BUCKETS.filter((b) => b.high).map((b) => [String(b.high), b]));
  // priority: exact high < exact low < variant high < variant low (lower is better)
  let best = null;
  const consider = (b, prio) => { if (b && (!best || prio < best.prio)) best = { b, prio }; };
  for (const p of parts) {
    // the leading "$" is often read as S/s; inside a number S means 5
    const body = p.trim().replace(/^[^0-9A-Za-z(]*[$Ss]?/, '').replace(/[Ss]/g, '5').replace(/[()]/g, '0');
    const d = ocrDigits(body);
    consider(highs.get(d), 0);
    consider(lows.get(d), 1);
    if (d.length > 4 && d[0] === '5') { // "$" read as 5
      consider(highs.get(d.slice(1)), 2);
      consider(lows.get(d.slice(1)), 3);
    }
  }
  if (best) return best.b;
  // whole string read without a separator (e.g. "$1,001$15000")
  const all = ocrDigits(t);
  for (const b of BUCKETS) if (b.high && all.startsWith(String(b.low)) && all.endsWith(String(b.high))) return b;
  return snapAmount(t);
}

function lev(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

/** Last resort for badly OCR'd amounts: nearest bucket by edit distance over digits. */
export function snapAmount(text) {
  const d = text.replace(/[OoDQ]/g, '0').replace(/[lI|!]/g, '1').replace(/[Ss]/g, '5').replace(/[^0-9]/g, '');
  if (d.length < 4) return null;
  let best = null, bestD = Infinity;
  for (const b of BUCKETS) {
    if (!b.high) continue;
    const dist = lev(d, `${b.low}${b.high}`);
    if (dist < bestD) { bestD = dist; best = b; }
  }
  return bestD <= Math.max(3, Math.ceil(d.length * 0.4)) ? best : null;
}

/** Parse a transaction date; uses the filing date to pick the plausible reading. */
export function parseDate(text, filedISO) {
  const filed = new Date(filedISO + 'T00:00:00Z').getTime();
  let s = text.replace(/\s+/g, '').replace(/^[SBR](?=[\/0-9lI|])/, '8').replace(/^[^0-9lI|!]+/, '').replace(/[.,~]+$/, '');
  // year with letters for digits: "2ll26", "2O26", "?026"
  s = s.replace(/[2?]([0OoDlI|!1][lI|!1]?|[lI|!]{2})(2[56])$/, (m, mid, y) => (mid.length === 2 ? '20' : '20') + y).replace(/\?0(2[56])$/, '20$1');
  // year written as "202G", "2O26", "z026", or with the slash+2 eaten: "8/10h026", "31100026"
  s = s.replace(/[Oo]/g, '0').replace(/[lI|!]/g, '1').replace(/G$/, '6').replace(/[hnW"•]+0?(2[56])$/, '/20$1');
  s = s.replace(/[^0-9/]/g, '');
  if (!/20\d\d$/.test(s) && /0?2[56]$/.test(s)) s = s.replace(/[0-9]?0?(2[56])$/, '/20$1');
  // "8/1017026": slash+2 read as "17"
  s = s.replace(/^(\d{1,2}\/\d{1,2})17(0\d\d)$/, '$1/2$2');
  const m = s.match(/^(.*?)(20\d\d)$/);
  let rest, years;
  if (m) {
    rest = m[1];
    const y = +m[2];
    years = [...new Set([y, y - 1, new Date(filed).getUTCFullYear(), new Date(filed).getUTCFullYear() - 1])];
  } else {
    const m2 = s.match(/^(.*?)\/?(\d\d)$/);
    if (!m2) return null;
    rest = m2[1];
    years = [2000 + +m2[2], new Date(filed).getUTCFullYear(), new Date(filed).getUTCFullYear() - 1];
  }
  rest = rest.replace(/\/$/, '');
  const cands = [];
  const tryMD = (ms, ds, penalty) => {
    if (!/^\d{1,2}$/.test(ms) || !/^\d{1,2}$/.test(ds)) return;
    const mo = +ms, d = +ds;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return;
    for (const y of years) {
      const t = Date.UTC(y, mo - 1, d);
      if (new Date(t).getUTCDate() !== d) continue;
      const age = (filed - t) / DAY;
      if (age < -3 || age > 400) continue;
      cands.push({ t, score: penalty + (age > 120 ? 5 : 0) + (y !== years[0] ? 1 : 0) });
    }
  };
  const pieces = rest.split('/');
  if (pieces.length === 2) tryMD(pieces[0], pieces[1], 0);
  // The trailing slash before the year is often read as "1"
  const variants = [rest];
  if (/1$/.test(rest)) variants.push(rest.slice(0, -1));
  for (const v of variants) {
    const vp = v.split('/');
    if (vp.length === 2) tryMD(vp[0], vp[1], v === rest ? 0 : 1);
    const digits = v.replace(/\//g, '');
    for (let i = 1; i < digits.length; i++) {
      tryMD(digits.slice(0, i), digits.slice(i), 2);
      // first slash misread as "1": m 1 d
      if (digits[i] === '1') tryMD(digits.slice(0, i), digits.slice(i + 1), 3);
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.score - b.score);
  return new Date(cands[0].t).toISOString().slice(0, 10);
}

export function parseType(text) {
  const t = text.toLowerCase().replace(/[^a-z]/g, '');
  if (/xch|exc|chang/.test(t)) return 'exchange';
  if (/partial/.test(t)) return 'sale';
  if (/rch|urc|rt:?h|n:?h|pur|uro/.test(text.toLowerCase().replace(/\s+/g, ''))) return 'purchase';
  // "Sale" is a short word that OCR turns into sale/salo/aolo/ulo/1810/11110;
  // "purchase" is long and usually garbled into dashes and dots ("IN----", "1..-")
  const a = text.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (a.length && a.length <= 6 && /sa|sl|al[eo]|^s|[l1i][oe0]$|[at][oe]$|^[l1i]+0$|ie$/.test(a)) return 'sale';
  if (t.length >= 7) return 'purchase';
  if (/[-.]{1,}/.test(text) && /^[^a-z]*(i\s?n|d\s?u|n|1|i|l\)u|iou|lou|pun)?[\s.,_~·-]*$/i.test(text.trim())) return 'purchase';
  return null;
}

const looksLikeDate = (s) => {
  const c = s.replace(/\s+/g, '');
  return /^[0-9lI|]{1,2}\/?[0-9lI|\/]{1,4}20[0-9]{2}$/.test(c.replace(/\/(?=20\d\d$)/, '')) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(c);
};

function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

/**
 * Parse one page's positioned text items.
 * items: [{s, x, y, w}] with y measured from the top. Returns array of raw rows.
 */
export function parsePage(page, filedISO) {
  const W = page.w, H = page.h;
  const items = page.items.map((i) => ({ ...i, rx: i.x / W, ry: i.y / H, rr: (i.x + i.w) / W }));
  // 1. date column: items that look like dates in the right half of the page
  const dateItems = items.filter((i) => i.rx > 0.5 && looksLikeDate(i.s));
  if (dateItems.length < 1) return [];
  const dateX = median(dateItems.map((i) => i.rx));
  const tolY = 0.008;
  // group items into anchor rows: every distinct y where a date-column item sits
  const inDateCol = items.filter((i) => Math.abs(i.rx - dateX) < 0.025 && /\d/.test(i.s) && i.ry > 0.12);
  const anchorYs = [];
  for (const it of inDateCol.sort((a, b) => a.ry - b.ry)) {
    if (!anchorYs.length || it.ry - anchorYs[anchorYs.length - 1] > tolY) anchorYs.push(it.ry);
  }
  const sameRow = (i, y) => Math.abs(i.ry - y) <= tolY;
  // type column: items left of the date column on anchor rows, rightmost one
  const typeXs = [];
  for (const y of anchorYs) {
    const left = items.filter((i) => sameRow(i, y) && i.rx < dateX - 0.01 && i.rx > 0.4).sort((a, b) => b.rx - a.rx);
    if (left[0] && /[a-z]{2}/i.test(left[0].s)) typeXs.push(left[0].rx);
  }
  const typeX = typeXs.length ? median(typeXs) : dateX - 0.07;
  // row-number column = the left-most column of the table body
  const body = items.filter((i) => i.ry > anchorYs[0] - 0.06 && i.ry < anchorYs[anchorYs.length - 1] + 0.03);
  const minX = Math.min(...body.map((i) => i.rx));
  const descX = (() => {
    // description column starts at the most common x right of the number column
    const xs = body.filter((i) => i.rx > minX + 0.02 && i.rx < typeX - 0.05).map((i) => +i.rx.toFixed(2));
    const counts = {};
    xs.forEach((x) => (counts[x] = (counts[x] || 0) + 1));
    return +Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || minX + 0.05;
  })();
  const numItems = body.filter((i) => i.rx < descX - 0.01).sort((a, b) => a.ry - b.ry);
  const rowTops = [];
  for (const it of numItems) if (!rowTops.length || it.ry - rowTops[rowTops.length - 1].ry > tolY) rowTops.push(it);

  const rows = [];
  anchorYs.forEach((ay, idx) => {
    // the row this anchor belongs to: last row-number at or above the anchor
    let top = null, next = null;
    for (const r of rowTops) {
      if (r.ry <= ay + tolY) top = r;
      else { next = r; break; }
    }
    const prevAnchor = idx > 0 ? anchorYs[idx - 1] : -1;
    const lo = Math.max(top ? top.ry - tolY : ay - 0.03, prevAnchor + tolY);
    const hi = next ? next.ry - tolY : ay + tolY;
    const descItems = items
      .filter((i) => i.ry >= lo && i.ry <= Math.max(hi, ay + tolY) && i.rx >= descX - 0.015 && i.rx < typeX - 0.004)
      .sort((a, b) => a.ry - b.ry || a.rx - b.rx);
    const typeText = items.filter((i) => sameRow(i, ay) && i.rx >= typeX - 0.004 && i.rx < dateX - 0.01).map((i) => i.s).join(' ');
    const dateText = items.filter((i) => sameRow(i, ay) && i.rx >= dateX - 0.03 && i.rx < dateX + 0.06 && !/\$/.test(i.s)).sort((a, b) => a.rx - b.rx).map((i) => i.s).join('');
    const amtText = items.filter((i) => sameRow(i, ay) && i.rx > dateX + 0.03).sort((a, b) => a.rx - b.rx).map((i) => i.s).join(' ');
    let desc = descItems.map((i) => i.s).join(' ');
    let type = parseType(typeText);
    if (!type) {
      // type merged into the description item ("SOLARI$ ENERGY ... o rt:ha,o")
      const m = desc.match(/\s(\S*(?:urc|rch|rt:h|ha[s5,]o|sal[eo])\S*)\s*$/i);
      if (m) { type = parseType(m[1]); desc = desc.slice(0, m.index); }
    }
    const notif = /\b(Y\s?[eoa][sa]|V[oe][sa])\b/i.test(amtText) ? true : /\bN\s?[oa]\b/i.test(amtText) ? false : null;
    rows.push({
      rowNo: top ? top.s.trim() : null,
      description: desc.replace(/\s+/g, ' ').trim(),
      typeRaw: typeText.trim(),
      type,
      dateRaw: dateText,
      date: parseDate(dateText, filedISO),
      amountRaw: amtText.trim(),
      bucket: parseAmount(amtText),
      lateNotification: notif,
      geom: { y: ay, x0: typeX - 0.006, x1: dateX - 0.012, h: tolY * 2.4 },
    });
  });
  return rows;
}

export function parseFiling(pages, filedISO) {
  const out = [];
  pages.forEach((p, i) => parsePage(p, filedISO).forEach((r) => out.push({ ...r, page: i + 1 })));
  return out;
}
