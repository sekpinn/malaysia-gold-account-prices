// Pure data functions for the page (no DOM). Tested by tests/test_data.mjs.

// One colour per bank (validated categorical order, never cycled). A bank's second account shares its
// colour and is drawn dashed, so nine accounts need only seven hues.
export const SERIES = [
  // key, name, colour slot, dashed (second account of the same bank)
  ["uob", "UOB", 1, false],
  ["cimb", "CIMB eGIA", 2, false],
  ["maybank", "Maybank GIA", 3, false],
  ["maybank-miga-i", "Maybank MIGA-i", 3, true],
  ["public-bank", "Public Bank", 4, false],
  ["rhb", "RHB", 5, false],
  ["rhb-igold", "RHB iGold", 5, true],
  ["mbsb-bank", "MBSB PrimeGold-i", 9, false],
  ["muamalat", "Muamalat Gold-i", 8, false],
  ["easigold", "Muamalat EasiGold (<RM15k)", 8, true],
  ["hsbc", "HSBC Gold Account", 10, false],
  ["bsn", "BSN", 6, false],
  ["bank-islam", "Bank Islam", 7, false],
];
export const NAME = Object.fromEntries(SERIES.map(([k, n]) => [k, n]));
export const SLOT = Object.fromEntries(SERIES.map(([k, , s]) => [k, s]));
export const DASHED = Object.fromEntries(SERIES.map(([k, , , d]) => [k, d]));
export const SESSIONS = { am: "11:35am", afternoon: "4pm", overnight: "10pm" };
export const SESSION_KEYS = Object.keys(SESSIONS);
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

// The day a run reports on: a 10pm run that starts after midnight belongs to the evening before.
export function slotDay(stamp, session) {
  if (session === "overnight" && +stamp.slice(11, 13) < 6) {
    const t = new Date(Date.UTC(+stamp.slice(0, 4), +stamp.slice(5, 7) - 1, +stamp.slice(8, 10)) - 864e5);
    return t.toISOString().slice(0, 10);
  }
  return stamp.slice(0, 10);
}

// One run per timestamp. `quotes` holds the price that counts for each account (status "used");
// `all` keeps every row, for the source check.
export function buildRuns(rows) {
  const by = new Map();
  for (const r of rows) {
    let run = by.get(r.run_at_myt);
    if (!run) {
      run = { stamp: r.run_at_myt, session: r.session, t: toDate(r.run_at_myt),
              day: slotDay(r.run_at_myt, r.session), quotes: {}, all: [] };
      by.set(r.run_at_myt, run);
    }
    run.all.push(r);
    if (r.status === "used" && NAME[r.key]) run.quotes[r.key] = r;
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

export function lastRunPerDay(runs) {
  const m = new Map();
  for (const r of runs) m.set(r.day, r);
  return [...m.values()];
}

export const latestDay = runs => (runs.length ? runs.at(-1).day : null);

// The last run of each slot on one day: { am, afternoon, overnight }, null where none yet.
export function dayBoard(runs, day) {
  const out = Object.fromEntries(SESSION_KEYS.map(s => [s, null]));
  for (const r of runs) if (r.day === day && Object.keys(r.quotes).length) out[r.session] = r;
  return out;
}

const MINUTE = 60000;
const RETRY_OFFSETS = [0, 60, 120];
const LAST_PUBLISH_MINUTE = 170; // 120 min + 40 min to start + 10 min to publish
const mytStamp = time => new Date(time + 8 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

export function boardDay(time) {
  const stamp = mytStamp(time);
  return stamp.slice(11) < "00:50" ? mytStamp(time - 864e5).slice(0, 10) : stamp.slice(0, 10);
}

export function readingStatus(day, index, time, run) {
  if (run) {
    const nextDay = run.stamp.slice(0, 10) !== day;
    return { label: "read " + clock(run.stamp) + (nextDay ? " next day" : ""), state: "done" };
  }
  const [h, m] = SCHEDULE_MYT[index];
  const start = +toDate(`${day} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  const elapsed = (time - start) / MINUTE;
  const next = RETRY_OFFSETS.find(offset => offset > elapsed);
  if (elapsed < 0) return { label: "due " + clock(mytStamp(start)), state: "due" };
  if (elapsed < 40) return { label: "awaiting pull", state: "waiting" };
  if (elapsed >= LAST_PUBLISH_MINUTE) return { label: "missed", state: "missed" };
  if (next !== undefined && elapsed >= next - 20) {
    const retry = mytStamp(start + next * MINUTE);
    return { label: "retry at " + clock(retry) + (retry.slice(0, 10) !== day ? " next day" : ""), state: "waiting" };
  }
  return { label: "awaiting retry result", state: "waiting" };
}

export const quotePrice = (q, side) => Number(side === "sell" ? q.bank_buys_rm_g : q.bank_sells_rm_g);
export const gapFromBest = (price, best) => Math.abs(price - best) / best * 100;

export function ranked(run, side = "buy") {
  const list = Object.values(run.quotes).map(q => ({
    key: q.key, name: NAME[q.key], buy: +q.bank_sells_rm_g, sell: +q.bank_buys_rm_g,
    spreadPct: +q.spread_pct, priceTime: q.price_time_myt, source: q.source,
    evening: q.after_hours === "true",
  })).sort((a, b) => side === "sell" ? b.sell - a.sell : a.buy - b.buy);
  const best = list[0]?.[side];
  return list.map((q, i) => ({ ...q, rank: i + 1, gapPct: gapFromBest(q[side], best) }));
}

// For each account in the log: its bank-page row and its rates.my row at this run (either may be null).
export function sourceChecks(run) {
  return SERIES.map(([key]) => ({
    key,
    official: run.all.find(r => r.key === key && r.source === "official") || null,
    ratesmy: run.all.find(r => r.key === key && r.source === "rates.my") || null,
  }));
}

export function quoteAvailability(check) {
  const statuses = [check.official?.status, check.ratesmy?.status];
  if (statuses.includes("stale")) return "Old quote";
  if (statuses.includes("estimated")) return "Estimate only";
  return "No quote";
}

export const grams = (amount, buyPrice) => (amount > 0 && buyPrice > 0 ? amount / buyPrice : 0);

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

// Average buy price per slot for one account (evening rates included: when you can buy matters).
// Null until every slot has `minDays` days.
export function sessionInsight(runs, key, minDays = 5, side = "buy") {
  const out = {};
  for (const s of SESSION_KEYS) {
    const days = lastRunPerDay(runs.filter(r => r.session === s && r.quotes[key]));
    if (days.length < minDays) return null;
    const vals = days.map(r => quotePrice(r.quotes[key], side));
    out[s] = { avg: vals.reduce((a, b) => a + b, 0) / vals.length,
               evening: days.some(r => r.quotes[key].after_hours === "true") };
  }
  return out;
}

export function insightProgress(runs, key) {
  return Math.min(...SESSION_KEYS.map(s =>
    lastRunPerDay(runs.filter(r => r.session === s && r.quotes[key])).length));
}

export function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || 10 * mag;
  const out = [];
  let v = Math.floor(lo / step) * step;
  out.push(+v.toFixed(6));
  while (v < hi - 1e-9) { v += step; out.push(+v.toFixed(6)); } // last tick at or above the highest value
  return out;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-12-07 17:10" -> "5:10 pm" (stored times are already Malaysia time).
export function clock(stamp) {
  if (!stamp) return "";
  const h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
  return `${h % 12 || 12}:${m} ${h < 12 ? "am" : "pm"}`;
}
export const sourceTime = stamp => stamp?.length === 10 ? dayLabel(stamp) : clock(stamp);
export const dayLabel = day => `${+day.slice(8, 10)} ${MONTHS[+day.slice(5, 7) - 1]}`;
export function weekday(day) {
  const t = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)));
  return t.toLocaleDateString("en-MY", { weekday: "long", timeZone: "UTC" });
}
