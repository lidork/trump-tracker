// Reads the OGE "President and Vice President" index and lists Donald J. Trump's filings.
const BASE = 'https://extapps2.oge.gov';
export const INDEX_URL = `${BASE}/201/Presiden.nsf/President%20and%20Vice%20President%20Index?OpenView`;

const UA = 'Mozilla/5.0 (compatible; trump-tracker/1.0)';

export async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

export async function fetchBuffer(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Returns [{id, label, kind, filed (YYYY-MM-DD|null), url, fileName}] for Trump's filings. */
export function parseIndex(html) {
  const out = [];
  const re = /href='(\/201\/Presiden\.nsf\/PAS\+Index\/([0-9A-F]{32})\/\$FILE\/([^']+))'[^>]*>(?:<img[^>]*>)?([^<]+)</g;
  for (const m of html.matchAll(re)) {
    const [, path, id, fileName, labelRaw] = m;
    if (!/trump/i.test(fileName)) continue;
    const label = labelRaw.trim();
    const d = label.match(/\((\d\d)\/(\d\d)\/(\d{4})\)/);
    out.push({
      id,
      label,
      kind: /transaction/i.test(label) ? 'transaction' : /annual/i.test(label) ? 'annual' : 'other',
      filed: d ? `${d[3]}-${d[1]}-${d[2]}` : null,
      fileName: decodeURIComponent(fileName),
      url: BASE + path.split('/').map((s) => encodeURIComponent(decodeURIComponent(s)).replace(/%24/g, '$').replace(/%2B/g, '+')).join('/'),
    });
  }
  return out;
}

export async function listFilings() {
  return parseIndex(await fetchText(INDEX_URL));
}
