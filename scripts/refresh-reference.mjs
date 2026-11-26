// Refreshes data/reference/securities.json (listed symbols + sectors) at most once a week.
// The sources sometimes block automated requests; on failure the committed copy is kept.
import fs from 'node:fs';
import path from 'node:path';
import { fetchReference, saveJSON } from './lib/securities.mjs';

const file = path.resolve(import.meta.dirname, '..', 'data', 'reference', 'securities.json');
const ageDays = fs.existsSync(file) ? (Date.now() - fs.statSync(file).mtimeMs) / 86400000 : Infinity;
const force = process.argv.includes('--force');
const meta = path.join(path.dirname(file), 'updated.txt');
const lastUpdate = fs.existsSync(meta) ? Date.parse(fs.readFileSync(meta, 'utf8').trim()) : 0;

if (!force && Date.now() - lastUpdate < 7 * 86400000) {
  console.log('reference list is less than a week old; skipping');
} else {
  try {
    const list = await fetchReference();
    if (list.length < 8000) throw new Error(`only ${list.length} symbols returned`);
    saveJSON(file, list, false);
    fs.writeFileSync(meta, new Date().toISOString().slice(0, 10) + '\n');
    console.log(`reference list refreshed: ${list.length} symbols`);
  } catch (e) {
    console.warn(`::warning::could not refresh the securities list (${e.message}); keeping the saved copy (${Math.round(ageDays)} days old)`);
  }
}
