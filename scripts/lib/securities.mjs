// Maps filing descriptions ("FIDELITY NATL INFORMATIO", "NETFLIXINC") to tickers + sectors.
import fs from 'node:fs';
import path from 'node:path';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

/** Download the listing universe: every US-listed symbol (with ETF flag) + sectors for stocks. */
export async function fetchReference(local = {}) {
  const get = async (url) => {
    const name = url.split('/').pop().split('?')[0];
    if (local[name]) return fs.readFileSync(local[name], 'utf8');
    const r = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json, text/plain, */*' } });
    const t = await r.text();
    if (!r.ok || t.trimStart().startsWith('<')) throw new Error(`blocked or failed: ${url}`);
    return t;
  };
  const secs = new Map();
  const add = (symbol, name, etf) => {
    if (!symbol || /[$]/.test(symbol) || /File Creation/.test(symbol)) return;
    secs.set(symbol, { symbol, name: name.trim(), etf });
  };
  for (const line of (await get('https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt')).split('\n').slice(1)) {
    const c = line.split('|');
    if (c.length > 7 && c[3] !== 'Y') add(c[0], c[1], c[6] === 'Y'); // skip test issues
  }
  for (const line of (await get('https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt')).split('\n').slice(1)) {
    const c = line.split('|');
    if (c.length > 6 && c[6] !== 'Y') add(c[0], c[1], c[4] === 'Y');
  }
  const screener = JSON.parse(await get('https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&download=true'));
  for (const r of screener.data.rows) {
    const s = secs.get(r.symbol.replace('/', '.')) || secs.get(r.symbol);
    if (s) { s.sector = r.sector || undefined; s.industry = r.industry || undefined; }
  }
  return [...secs.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
}

// --- normalisation -------------------------------------------------------------------------

const ABBR = {
  NATL: 'NATIONAL', INTL: 'INTERNATIONAL', HLDGS: 'HOLDINGS', HLDG: 'HOLDING', HLDS: 'HOLDINGS', TECH: 'TECHNOLOGIES', TECHS: 'TECHNOLOGIES',
  SYS: 'SYSTEMS', SVCS: 'SERVICES', SVC: 'SERVICE', MGMT: 'MANAGEMENT', FINL: 'FINANCIAL', FIN: 'FINANCIAL', PPTY: 'PROPERTY', PPTYS: 'PROPERTIES',
  ENTMT: 'ENTERTAINMENT', COMMUN: 'COMMUNICATIONS', COMMS: 'COMMUNICATIONS', COS: 'COMPANIES', LABS: 'LABORATORIES', LAB: 'LABORATORIES',
  PHARMA: 'PHARMACEUTICALS', PHARMACEUTICAL: 'PHARMACEUTICALS', BANCORPORATION: 'BANCORP', MTRS: 'MOTORS', MTR: 'MOTOR', ELEC: 'ELECTRIC',
  INSTR: 'INSTRUMENTS', INSTRS: 'INSTRUMENTS', INDS: 'INDUSTRIES', IND: 'INDUSTRIES', AMER: 'AMERICA', AMERN: 'AMERICAN', DEV: 'DEVELOPMENT',
  RES: 'RESOURCES', RESRCS: 'RESOURCES', CMNTY: 'COMMUNITY', SOLTNS: 'SOLUTIONS', SOLNS: 'SOLUTIONS', PMTS: 'PAYMENTS', GRP: 'GROUP',
  MFG: 'MANUFACTURING', ENGR: 'ENGINEERING', EQUIP: 'EQUIPMENT', INVT: 'INVESTMENT', INVTS: 'INVESTMENTS', TR: 'TRUST', CORPORATION: 'CORP',
  INCORPORATED: 'INC', COMPANY: 'CO', LIMITED: 'LTD', WHSL: 'WHOLESALE', STRT: 'STREET', SLCT: 'SELECT', SCTR: 'SECTOR', INDSTL: 'INDUSTRIAL',
  DESIGNS: 'DESIGN', AUTOMOTIVE: 'AUTO', BRANDS: 'BRANDS', BK: 'BANK', BKS: 'BANKS', SCIENTIFIC: 'SCIENTIFIC', SVGS: 'SAVINGS', CAP: 'CAPITAL',
  GLBL: 'GLOBAL', HLTH: 'HEALTH', HLTHCARE: 'HEALTHCARE', ENGY: 'ENERGY', PETE: 'PETROLEUM', CHEM: 'CHEMICAL', MED: 'MEDICAL', TELECOMM: 'TELECOMMUNICATIONS',
  RESH: 'RESEARCH', DIV: 'DIVIDEND', PANY: 'CO', NTNL: 'NATIONAL', INDTY: 'INDEMNITY', MKTS_: 'MARKETS', INDUSTR: 'INDUSTRIES', APT: 'APARTMENT', CMNTYS: 'COMMUNITIES', WKS: 'WORKS', RLTY: 'REALTY', SOFTWRE: 'SOFTWARE', MGT: 'MANAGEMENT', ENTERPRISES: 'ENTERPRISES',
  AUTOMOTIVE_: 'AUTOMOTIVE', CTRS: 'CENTERS', CTR: 'CENTER', BRDS: 'BOARDS', MKTS: 'MARKETS', MKT: 'MARKET', INTERACTV: 'INTERACTIVE', ELECTRS: 'ELECTRONICS',
  DIAGNOSTCS: 'DIAGNOSTICS', THERAPEUTCS: 'THERAPEUTICS', BIOSCIENCES: 'BIOSCIENCES', ACQSTN: 'ACQUISITION', SEMICONDUCTR: 'SEMICONDUCTOR', AIRLS: 'AIRLINES',
  TELECOM: 'TELECOMMUNICATIONS', LTD_: 'LTD', HOMES: 'HOMES', BCORP: 'BANCORP', BANCSHS: 'BANCSHARES', BANCSHARES: 'BANCSHARES', PTNRS: 'PARTNERS', PRTNRS: 'PARTNERS',
  ISHARES: 'ISHARES', LSHARES: 'ISHARES', LSHAROS: 'ISHARES', ISHAROS: 'ISHARES', STRAET: 'STREET', STROOT: 'STREET',
};
// words that never identify the company (and ETF wrapper words, removed on both sides)
const NOISE = /\b(UNSOLICITED|SOLICITED|ORDER|DISCRETION(ARY)?|EXERCISED|ALLOCATOR|AVERAGE|UNIT|PRICE|TRANSACTION|YOUR|BROKER|COM|COMMON|STOCK|SHS|SHARES?|ORD|ORDINARY|NEW|REIT|SPONSORED|ADR|ADS|NPV|REG|CL|CLASS [A-C]\b|CLASS|F|USD|ISIN\S*|CUSIP\S*|DEL|IRELAND|ETF|ELF|EFT|FUND|INDEX|TRUST|SERIES|PORTFOLIO|FD)\b/g;
const SUFFIX = /(INCORPORATED|INC|CORPORATION|CORP|COMPANY|CO|LTD|PLC|LLC|LP|NV|SA|AG|SE|THE|HOLDINGS?|HLDGS?|GROUP|INCC|INCCL)$/;
// broker boilerplate appended to some descriptions; everything after it is junk
const TAIL = /\s(COM\s+)?(UN)?S[O0]L[A-Z1l]*C[A-Z1l]*\b.*$|\sD[I1L]SC[A-Z1l]*\b.*$|\sUNIT\s+PR.*$|\sYOUR\s+BR.*$|\sMAKES A MARKET.*$|\sJ\.?\s?P\.?\s?MORGAN.*$/i;

const ocrFix = (s) => s.toUpperCase()
  .replace(TAIL, '')
  .replace(/\b(USD|PAR)\s*\$?[\d.]+/g, ' ') // "USD0.001", "PAR $.01"
  .replace(/\$(?=[A-Z])/g, 'S').replace(/(?<=[A-Z])\$/g, 'S') // "INSTR$" -> INSTRS
  .replace(/^[!|]/, 'I').replace(/^SHARES\b/, 'ISHARES')
  // share-class / series labels ("CL B", "CLASS CLASS A", "SER A", "SERIES C"); the class is read separately by classOf
  .replace(/\bCL(ASS)?\.?\s*(CLASS\s*|SERIES\s*)?[A-C]\b/g, ' ').replace(/\bSER(IES)?\s+[A-C]\b/g, ' ')
  .replace(/\b(MON STOCK|AVG|EQUITY CLASS EQUITY|NON VOTING|SHS)\b/g, ' ')
  // trailing state of incorporation after the legal suffix: "PROGRESSIVE CORP OH", "LINCOLN NATL CORP IND"
  .replace(/\b(CORP|INC|CO|LTD)\s+(OH|VA|IND|DEL|PA|MD|NY|LA|WIS|MINN|TEX|N J|NJ)\s*$/, '$1')
  .replace(/[^A-Z0-9&\s]/g, ' ');

/** Fold characters OCR confuses into one class, so look-alikes compare equal. */
export const fold = (c) => c.replace(/[0DQ]/g, 'O').replace(/[1LIT]/g, 'I').replace(/[5$]/g, 'S').replace(/8/g, 'B').replace(/2/g, 'Z').replace(/6/g, 'G').replace(/RN/g, 'M').replace(/VV/g, 'W');

export function classOf(desc) {
  const m = desc.toUpperCase().match(/\bCL(?:ASS)?\.? ?([ABC])\b|\bCLASS([ABC])\b|\b(?:CLASSA|CL A)\b/);
  return m ? (m[1] || m[2] || 'A') : null;
}

/** Core identifying string: upper case, abbreviations expanded, noise and legal suffixes removed, spaces removed. */
export function core(name) {
  return stripGlued(coreWords(name).join(''));
}
function coreWords(name) {
  let s = ocrFix(name);
  s = s.replace(/\b[A-Z]+\b/g, (w) => ABBR[w] || w);
  s = s.replace(NOISE, ' ').replace(NOISE, ' ');
  const words = s.split(/[\s&]+/).filter(Boolean);
  // strip legal suffixes from the end (also when glued on: "NETFLIXINC")
  for (let i = 0; i < 3 && words.length; i++) {
    const last = words[words.length - 1];
    const stripped = last.replace(SUFFIX, '');
    if (!stripped) words.pop();
    else if (stripped !== last && stripped.length >= 3) words[words.length - 1] = stripped;
  }
  if (words[0] === 'THE') words.shift();
  return words;
}
const GLUED = /(INCORPORATED|INC|CORPORATION|CORP|COMPANY|CO|LTD|PLC|LLC|HLDGS|HOLDINGS)(C?L(ASS)?[ABC]?)?$/;
function stripGlued(c) {
  for (let i = 0; i < 3; i++) { const t = c.replace(GLUED, ''); if (t.length < 2 || t === c) break; c = t; }
  return c;
}

export function isBond(desc) {
  if (/\d\s?%|\b\d{1,2}\/\d{2}\/\d{2,4}\b/.test(desc) && !/\bETF\b|\bELF\b|\bFUND\b/i.test(desc)) return true;
  return /\bDUE\b|B\/E|\d\.\d+ ?%|\bNTS\b|\bNOTES?\b|\bDTD|\bPERP\b|\bREV\b|RFDG|\bDEB(S|ENTURES?)?\b|\bSR\b.*\b20\d\d\b|\bBDS?\b|\bMUN\b|\bSCH DIST\b|\bCNTY\b|\bAUTH\b|\bTREAS(URY)? (BILL|NOTE|BOND)\b/i.test(desc)
    && !/\bETF\b|\bFUND\b|\bTRUST\b.*\bETF\b/i.test(desc);
}
export const isMunicipal = (desc) => /\b(CNTY|COUNTY|SCH|DIST|AUTH|REV|RFDG|CITY|ST HSG|TWP|MUNI|STATE OF|COMWLTH|PORT|WTR|SWR|UNIV|HOSP|TPK|BRD)\b/i.test(desc);

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const JUNK_LISTING = /warrant|\bright|\bunits?\b|preferred|depositary shares? represent|notes? due|debentures|% |\bpfd\b|subordinated|perpetual|contingent value|trust preferred/i;

export class Resolver {
  constructor(securities, overrides = {}) {
    this.overrides = Object.fromEntries(Object.entries(overrides).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [k.toUpperCase().replace(/\s+/g, ' ').trim(), v]));
    this.bySymbol = new Map(securities.map((s) => [s.symbol, s]));
    this.idx = new Map();
    for (const s of securities) {
      if (JUNK_LISTING.test(s.name)) continue;
      const c = fold(core(s.name.replace(/ - .*$/, '').replace(/\([^)]*\)/g, ' ')));
      if (c.length < 2) continue;
      const ref = { s, c, cls: classOf(s.name) };
      for (const k of new Set([c.slice(0, 3), c.slice(1, 4)])) {
        if (!this.idx.has(k)) this.idx.set(k, []);
        this.idx.get(k).push(ref);
      }
    }
  }

  score(q, cls) {
    const cands = new Set([...(this.idx.get(q.slice(0, 3)) || []), ...(this.idx.get(q.slice(1, 4)) || [])]);
    let best = null;
    for (const r of cands) {
      let score;
      if (r.c === q) score = 1;
      else if (q.length >= 7 && r.c.startsWith(q)) score = 0.96 - (r.c.length - q.length) * 0.002; // truncated name
      else if (r.c.length >= 6 && q.startsWith(r.c) && q.length - r.c.length <= 4) score = 0.9; // trailing junk in desc
      else {
        const maxD = Math.max(1, Math.floor(Math.min(q.length, r.c.length) * 0.18));
        const d = lev(q, r.c.slice(0, Math.max(q.length, Math.min(r.c.length, q.length + 2))), maxD);
        if (d > maxD) continue;
        score = 0.92 - d / q.length;
      }
      if (cls && r.cls && cls !== r.cls) score -= 0.08;
      if (!cls && r.cls && r.cls !== 'A') score -= 0.02;
      score -= r.s.symbol.length * 0.001; // prefer the primary symbol on ties
      if (!best || score > best.score) best = { r, score };
    }
    return best;
  }

  resolve(desc) {
    const key = desc.toUpperCase().replace(/\s+/g, ' ').trim();
    if (key in this.overrides) {
      const t = this.overrides[key];
      return t ? { symbol: t, how: 'override' } : null;
    }
    if (isBond(desc)) return null;
    const words = coreWords(desc);
    if (words.join('').length < 2) return null;
    const cls = classOf(desc);
    // multi-line descriptions sometimes come out rotated ("COM INC AMAZON") -> try each rotation
    let best = null;
    for (let k = 0; k < Math.min(words.length, 6); k++) {
      const q = fold(core([...words.slice(k), ...words.slice(0, k)].join(' ')));
      if (q.length < 2) continue;
      const b = this.score(q, cls);
      if (b && q.length < 4 && b.r.c !== q) continue; // very short names ("HP"): exact matches only
      if (b && k > 0) b.score -= 0.01;
      if (b && (!best || b.score > best.score)) best = b;
    }
    if (!best || best.score < 0.8) return null;
    // Berkshire class A shares cost ~$700k each; unlabeled trades are class B
    if (best.r.s.symbol === 'BRK.A' && cls !== 'A') return { symbol: 'BRK.B', how: 'fuzzy', score: +best.score.toFixed(3) };
    return { symbol: best.r.s.symbol, how: best.score >= 0.995 ? 'exact' : 'fuzzy', score: +best.score.toFixed(3) };
  }

  info(symbol) { return this.bySymbol.get(symbol); }
}

export function loadJSON(p, fallback) {
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback;
}
export function saveJSON(p, v, pretty = true) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, pretty ? 2 : 0) + '\n');
}
