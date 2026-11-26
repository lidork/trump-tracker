// Daily job: find new 278-T filings on the OGE index, parse them, and save rows to data/filings/.
// Usage: node scripts/update.mjs [--reparse] [--pdf-cache=.cache/pdf]
import fs from 'node:fs';
import path from 'node:path';
import { listFilings, fetchBuffer } from './lib/oge.mjs';
import { extractFiling, PARSER_VERSION } from './lib/extract.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const MANIFEST = path.join(DATA, 'filings.json');
const args = process.argv.slice(2);
const reparse = args.includes('--reparse');
const cacheDir = path.resolve(ROOT, (args.find((a) => a.startsWith('--pdf-cache=')) || '--pdf-cache=.cache/pdf').split('=')[1]);

fs.mkdirSync(path.join(DATA, 'filings'), { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });
const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : [];
const byId = new Map(manifest.map((f) => [f.id, f]));

const filings = (await listFilings()).filter((f) => f.kind === 'transaction');
console.log(`OGE index: ${filings.length} transaction reports`);

const changed = [];
for (const f of filings) {
  const prev = byId.get(f.id);
  if (prev && !(reparse && prev.parserVersion < PARSER_VERSION) && !prev.manual) continue;
  if (prev?.manual) continue; // hand-transcribed filings are never overwritten
  console.log(`Processing ${f.label} - ${f.fileName}`);
  const pdfPath = path.join(cacheDir, `${f.id}.pdf`);
  if (!fs.existsSync(pdfPath)) fs.writeFileSync(pdfPath, await fetchBuffer(f.url));
  const { rows, pages, ocrPages } = await extractFiling(fs.readFileSync(pdfPath), f.filed, { log: console.log });
  const unknownType = rows.filter((r) => !r.type).length;
  const problems = [];
  if (!rows.length) problems.push('no rows parsed');
  if (ocrPages) problems.push(`${ocrPages} scanned page(s) read with OCR; amounts may be wrong`);
  if (unknownType > rows.length * 0.05) problems.push(`${unknownType} rows with unreadable buy/sell type`);
  fs.writeFileSync(path.join(DATA, 'filings', `${f.id}.json`), JSON.stringify(rows, null, 0));
  const entry = {
    id: f.id, label: f.label, filed: f.filed, fileName: f.fileName, url: f.url,
    pages, rows: rows.length, ocrPages, unknownType,
    status: problems.length ? 'needs_review' : 'ok', problems,
    parserVersion: PARSER_VERSION, processedAt: new Date().toISOString().slice(0, 10),
  };
  byId.set(f.id, entry);
  changed.push(entry);
  console.log(`  -> ${rows.length} rows${problems.length ? ' | ' + problems.join('; ') : ''}`);
}

const out = [...byId.values()].sort((a, b) => (a.filed || '').localeCompare(b.filed || '') || a.fileName.localeCompare(b.fileName));
fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 2) + '\n');
try { (await import('./lib/ocr.mjs')).closeOcr(); } catch {}

// Report for the GitHub workflow
const review = changed.filter((c) => c.status === 'needs_review');
fs.writeFileSync(path.join(ROOT, '.update-report.json'), JSON.stringify({ changed: changed.map((c) => c.id), review }, null, 2));
console.log(`New/updated filings: ${changed.length}; needing review: ${review.length}`);
