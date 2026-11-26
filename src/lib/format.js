export function money(v, { sign = false, digits } = {}) {
  if (v == null || Number.isNaN(v)) return '—';
  const a = Math.abs(v);
  const s = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  let body;
  if (a >= 1e9) body = (a / 1e9).toFixed(digits ?? 2) + 'B';
  else if (a >= 1e6) body = (a / 1e6).toFixed(digits ?? 2) + 'M';
  else if (a >= 1e3) body = (a / 1e3).toFixed(digits ?? 1) + 'K';
  else body = a.toFixed(0);
  return `${s}$${body}`;
}

export const int = (v) => (v == null ? '—' : v.toLocaleString('en-US'));
export const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(d)}%`);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function date(iso, { year = true } = {}) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}${year ? `, ${y}` : ''}`;
}
export const monthLabel = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} '${String(y).slice(2)}`;
};

export function range(low, high) {
  if (high == null) return `Over ${money(low - 1, { digits: 0 })}`;
  return `${money(low, { digits: low >= 1e6 ? 0 : 0 })} – ${money(high, { digits: 0 })}`;
}

export const typeLabel = { B: 'Buy', S: 'Sell', X: 'Exchange', '?': 'Unknown' };
