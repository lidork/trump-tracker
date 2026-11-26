// OCR fallback for scanned pages: find the table grid in the page image, crop each
// cell, and OCR the cells one by one (tesseract is far more accurate on single lines).
import { createCanvas } from '@napi-rs/canvas';
import { createWorker, PSM } from 'tesseract.js';
import fs from 'node:fs';

let worker;
async function getWorker() {
  if (!worker) worker = await createWorker('eng');
  return worker;
}
export async function closeOcr() { if (worker) await worker.terminate(); worker = undefined; }

/** Render a page; returns a grayscale canvas for OCR and a dark-pixel mask for grid detection. */
export async function renderPage(page, scale = 3, binarize = false) {
  const vp = page.getViewport({ scale });
  const W = Math.round(vp.width), H = Math.round(vp.height);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const dark = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    // darkest channel, so the yellow/blue form tints become near-white
    const g = Math.min(d[i], d[i + 1], d[i + 2]);
    const v = binarize ? (g < 150 ? 0 : 255) : g;
    d[i] = d[i + 1] = d[i + 2] = v;
    dark[p] = g < 150 ? 1 : 0;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas, ctx, dark, W, H, scale };
}

function runs(n, pred) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const on = i < n && pred(i);
    if (on && start < 0) start = i;
    if (!on && start >= 0) { out.push({ start, end: i - 1, c: Math.round((start + i - 1) / 2) }); start = -1; }
  }
  return out;
}

/** Detect the table's vertical and horizontal lines. */
export function detectGrid({ dark, W, H }) {
  const colFill = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    let best = 0, cur = 0, gap = 0;
    for (let y = 0; y < H; y++) {
      if (dark[y * W + x] || (x + 1 < W && dark[y * W + x + 1])) { cur += 1 + gap; gap = 0; if (cur > best) best = cur; }
      else if (cur > 0 && gap < 3) gap++;
      else { cur = 0; gap = 0; }
    }
    colFill[x] = best / H;
  }
  const vLines = runs(W, (x) => colFill[x] > 0.3);
  if (vLines.length < 2) return null;
  const left = vLines[0].c, right = vLines[vLines.length - 1].c;
  const rowFill = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = left; x <= right; x++) n += dark[y * W + x] || (y + 1 < H && dark[(y + 1) * W + x]) ? 1 : 0;
    rowFill[y] = n / (right - left + 1);
  }
  const hLines = runs(H, (y) => rowFill[y] > 0.55);
  if (hLines.length < 3) return null;
  return { hLines, vLines };
}

async function ocrRegion(img, x0, y0, x1, y1, whitelist, upscale) {
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return '';
  let ink = 0;
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) ink += img.dark[y * img.W + x];
  if (ink < 4) return '';
  const c = createCanvas(Math.round(w * upscale) + 24, Math.round(h * upscale) + 24);
  const cx = c.getContext('2d');
  cx.fillStyle = '#fff';
  cx.fillRect(0, 0, c.width, c.height);
  cx.imageSmoothingEnabled = true;
  cx.drawImage(img.canvas, x0, y0, w, h, 12, 12, Math.round(w * upscale), Math.round(h * upscale));

  const wk = await getWorker();
  await wk.setParameters({
    tessedit_pageseg_mode: h > 22 * img.scale ? PSM.SINGLE_BLOCK : PSM.SINGLE_LINE,
    tessedit_char_whitelist: whitelist,
  });
  const { data } = await wk.recognize(c.toBuffer('image/png'));
  return data.text.replace(/\s+/g, ' ').trim();
}

// per-column character whitelists, counted from the right edge of the table
const WL = ['', 'YesNo', '0123456789/', 'purchasePURCHASEsaleSALEexchangeEXCHANGE() ', '', ''];

/**
 * OCR the transaction table on a page. Returns rows of cell strings, left to right:
 * [#, description, type, date, notification, amount] for the 278-T layout.
 */
export async function ocrTable(page, { scale = 3, upscale = 1, ext = 2.5, binarize = true } = {}) {
  const img = await renderPage(page, scale, binarize);
  const grid = detectGrid(img);
  if (!grid || grid.vLines.length < 6) return [];
  const { hLines, vLines } = grid;
  // white out the vertical grid lines, then crop each cell slightly past its bottom
  // line (the text sits right on the line)
  const { ctx, dark, W } = img;
  ctx.fillStyle = '#fff';
  const T = hLines[0].c, B = hLines[hLines.length - 1].c;
  for (const v of vLines) {
    ctx.fillRect(v.start - 1, T, v.end - v.start + 3, B - T);
    for (let y = T; y < B; y++) dark.fill(0, y * W + v.start - 1, y * W + v.end + 2);
  }
  const L = vLines[0].c, R = vLines[vLines.length - 1].c;
  for (const h of hLines) {
    ctx.fillRect(L, h.start - 1, R - L, h.end - h.start + 3);
    for (let y = h.start - 1; y <= h.end + 1; y++) dark.fill(0, y * W + L, y * W + R);
  }
  const rows = [];
  for (let i = 0; i < hLines.length - 1; i++) {
    const y0 = hLines[i].end + 1, y1 = Math.min(hLines[i + 1].start + Math.round(ext * scale), img.H);
    if (y1 - y0 < 8 * scale) continue;
    const nCols = vLines.length - 1;
    const cells = [];
    for (let j = 0; j < nCols; j++) {
      const x0 = vLines[j].end + 2, x1 = vLines[j + 1].start - 1;
      if (x1 - x0 < 6 * scale) continue;
      cells.push(await ocrRegion(img, x0, y0, x1, y1, i < 4 ? '' : WL[nCols - 1 - j] ?? '', upscale));
    }
    rows.push(cells);
  }
  return rows;
}

/**
 * OCR small regions of one page. rects: [{x0, x1, y, h}] in page-relative units (0..1),
 * y = vertical center. Returns one string per rect.
 */
export async function ocrCells(page, rects, { scale = 3, whitelist = '' } = {}) {
  const img = await renderPage(page, scale, true);
  const out = [];
  const wk = await getWorker();
  await wk.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: whitelist });
  for (const r of rects) {
    const x0 = Math.max(0, Math.round(r.x0 * img.W)), x1 = Math.min(img.W, Math.round(r.x1 * img.W));
    const y0 = Math.max(0, Math.round((r.y - r.h / 2) * img.H)), y1 = Math.min(img.H, Math.round((r.y + r.h / 2) * img.H));
    const w = x1 - x0, h = y1 - y0;
    if (w < 4 || h < 4) { out.push(''); continue; }
    const c = createCanvas(w + 24, h + 24);
    const cx = c.getContext('2d');
    cx.fillStyle = '#fff';
    cx.fillRect(0, 0, c.width, c.height);
    cx.drawImage(img.canvas, x0, y0, w, h, 12, 12, w, h);
    const { data } = await wk.recognize(c.toBuffer('image/png'));
    out.push(data.text.replace(/\s+/g, ' ').trim());
  }
  return out;
}
