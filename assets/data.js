// Pure data functions for the chart page (no DOM). Tested by tests/test_data.mjs.

// Colour follows the account, never its rank. Slots are the validated categorical order.
export const SERIES = [
  ["uob", "UOB", 1], ["cimb", "CIMB eGIA", 2], ["maybank", "Maybank GIA", 3],
  ["public-bank", "Public Bank", 4], ["rhb", "RHB", 5], ["maybank-miga-i", "Maybank MIGA-i", 6],
  ["bsn", "BSN", 7], ["bank-islam", "Bank Islam", 8],
];
export const NAME = Object.fromEntries(SERIES.map(([k, n]) => [k, n]));
export const SLOT = Object.fromEntries(SERIES.map(([k, , s]) => [k, s]));
export const SESSIONS = { am: "11:35am", afternoon: "4pm", overnight: "10pm" };
export const SCHEDULE_MYT = [[11, 35], [16, 0], [22, 0]];

export const esc = v => String(v).replace(/[&<>"']/g,
  c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.length === head.length)
    .map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export const toDate = stamp => new Date(stamp.replace(" ", "T") + ":00+08:00");

// One run per timestamp: daytime, non-estimated quotes only, one per account, the bank's own
// page preferred over the aggregator. Excluded after-hours accounts are remembered per run.
export function buildRuns(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!NAME[r.key]) continue;
    let run = by.get(r.run_at_myt);
    if (!run) {
      run = { stamp: r.run_at_myt, session: r.session, t: toDate(r.run_at_myt), quotes: {}, evening: {}, afterHours: new Set() };
      by.set(r.run_at_myt, run);
    }
    if (r.after_hours === "true") {
      run.afterHours.add(r.key);
      if (!run.evening[r.key]) run.evening[r.key] = r;
      continue;
    }
    if (r.estimated === "true") continue;
    const held = run.quotes[r.key];
    if (!held || (held.source !== "official" && r.source === "official")) run.quotes[r.key] = r;
  }
  return [...by.values()].filter(r => Object.keys(r.quotes).length || Object.keys(r.evening).length)
    .sort((a, b) => a.t - b.t);
}

export function lastRunPerDay(runs) {
  const m = new Map();
  for (const r of runs) m.set(r.stamp.slice(0, 10), r);
  return [...m.values()];
}

export function ranked(run) {
  const list = Object.values(run.quotes).map(q => ({
    key: q.key, name: NAME[q.key], buy: +q.bank_sells_rm_g, sell: +q.bank_buys_rm_g,
    spreadPct: +q.spread_pct, quotedAt: q.quoted_at, source: q.source,
  })).sort((a, b) => a.buy - b.buy);
  const floor = list.length ? list[0].buy : 0;
  return list.map((q, i) => ({ ...q, rank: i + 1, gapPct: (q.buy / floor - 1) * 100 }));
}

export const grams = (amount, buyPrice) => (amount > 0 && buyPrice > 0 ? amount / buyPrice : 0);

export function previousRun(runs, run) {
  const i = runs.indexOf(run);
  return i > 0 ? runs[i - 1] : null;
}

// Next scheduled run after `now`, as a Date.
export function nextRun(now) {
  const myt = new Date(now.getTime() + 8 * 3600e3);
  const day = Date.UTC(myt.getUTCFullYear(), myt.getUTCMonth(), myt.getUTCDate());
  for (let d = 0; d < 2; d++) {
    for (const [h, m] of SCHEDULE_MYT) {
      const t = new Date(day + d * 864e5 + (h * 60 + m - 480) * 60e3);
      if (t > now) return t;
    }
  }
  return null;
}

// Average buy price per run slot for one account, counting evening (after-hours) prices too,
// because when you can buy matters here. Null until every slot has `minDays` days.
export function sessionInsight(runs, key, minDays = 5) {
  const priceOf = r => r.quotes[key] || r.evening[key];
  const out = {};
  for (const s of Object.keys(SESSIONS)) {
    const days = lastRunPerDay(runs.filter(r => r.session === s && priceOf(r)));
    if (days.length < minDays) return null;
    const vals = days.map(r => +priceOf(r).bank_sells_rm_g);
    out[s] = { avg: vals.reduce((a, b) => a + b, 0) / vals.length,
               evening: days.some(r => !r.quotes[key]) };
  }
  return out;
}

export function insightProgress(runs, key) {
  return Math.min(...Object.keys(SESSIONS).map(s =>
    lastRunPerDay(runs.filter(r => r.session === s && (r.quotes[key] || r.evening[key]))).length));
}

export function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || 10 * mag;
  const out = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Each source writes its price time differently; show them all as "7 Dec, 9:30 am".
// Returns the raw text unchanged if no date is found.
export function priceTime(raw) {
  const s = String(raw);
  let day, mon, year;
  const slash = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const words = s.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
  if (slash) [day, mon, year] = [+slash[1], +slash[2], +slash[3]];
  else if (words && MONTHS.includes(words[2][0].toUpperCase() + words[2].slice(1, 3).toLowerCase())) {
    day = +words[1]; year = +words[3];
    mon = MONTHS.indexOf(words[2][0].toUpperCase() + words[2].slice(1, 3).toLowerCase()) + 1;
  } else return { text: s, day: null };
  let text = `${day} ${MONTHS[mon - 1]}`;
  const tm = s.match(/(\d{1,2})[:.](\d{2})\s*([ap]\.?m)?/i);
  if (tm) {
    let h = +tm[1];
    const ap = tm[3] ? tm[3][0].toLowerCase() : (h >= 12 ? "p" : "a");
    if (!tm[3]) h = h % 12 || 12;
    text += `, ${h}:${tm[2]} ${ap}m`;
  }
  return { text, day: `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
}
