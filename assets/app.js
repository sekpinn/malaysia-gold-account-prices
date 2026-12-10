// Gold Sheet page. Data rules live in data.js; the history chart in chart.js; helpers in ui.js.
import { initHistory, updateHistory } from "./chart.js";
import * as D from "./data.js";
import { $, color, rm, pct, mark, who, initTip, hover } from "./ui.js";


const selling = new URLSearchParams(location.search).get("side") === "sell";
const side = selling ? "sell" : "buy";
const price = q => D.quotePrice(q, side);
const bestLabel = selling ? "Highest payout" : "Cheapest";
document.documentElement.dataset.side = side;
const state = { side, session: "am", metric: "price", range: 90, amount: selling ? 1 : 1000, hidden: new Set() };
let RUNS = [];

/* ---------- URL state (filters are shareable) ---------- */
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (D.SESSIONS[p.get("s")]) state.session = p.get("s");
  if (["price", "pct"].includes(p.get("m"))) state.metric = p.get("m");
  if (["30", "90", "3650"].includes(p.get("r"))) state.range = +p.get("r");
  const amt = +p.get("amt");
  if (amt > 0 && amt < 1e8) state.amount = amt;
  (p.get("hide") || "").split(",").filter(k => D.NAME[k]).forEach(k => state.hidden.add(k));
}
function writeHash() {
  const p = new URLSearchParams({ s: state.session, m: state.metric, r: state.range, amt: state.amount });
  if (state.hidden.size) p.set("hide", [...state.hidden].join(","));
  history.replaceState(null, "", "#" + p);
}

const todaysBoard = () => D.dayBoard(RUNS, D.boardDay(Date.now()));
const latestRun = () => [...RUNS].reverse().find(r => Object.keys(r.quotes).length) || null;
const fullDate = day => `${D.weekday(day)}, ${D.dayLabel(day)} ${day.slice(0, 4)}`;

/* ---------- Masthead ---------- */
function renderMast(latest) {
  if (!latest) { $("dateline").textContent = "Waiting for the first reading."; return; }
  const list = D.ranked(latest, side), best = list[0], next = list[1];
  const isToday = latest.day === D.boardDay(Date.now());
  $("dateline").textContent = (isToday ? "" : "Latest readings · ") + fullDate(latest.day);
  $("headline").innerHTML = selling
    ? `${D.esc(best.name)} pays the most for gold, at <em>${rm(best.sell)}</em> a gram.`
    : `${D.esc(best.name)} is the cheapest gold account, at <em>${rm(best.buy)}</em> a gram.`;
  $("standfirst").textContent = `At the ${D.SESSIONS[latest.session]} reading, ${list.length} accounts had qualifying quotes.` +
    (next ? ` ${next.name} was ${next.gapPct.toFixed(2)}% ${selling ? "below the highest payout" : "above the lowest price"}.` : "");
  const board = todaysBoard();
  const now = Date.now(), day = D.boardDay(now);
  const statuses = D.SESSION_KEYS.map((slot, i) => D.readingStatus(day, i, now, board[slot]));
  const upcoming = statuses.findIndex(status => ["waiting", "due"].includes(status.state));
  $("readings").innerHTML = D.SESSION_KEYS.map((s, i) => {
    const run = board[s], note = statuses[i].label;
    const cls = run ? (run === latest ? "done latest" : "done") : i === upcoming ? "next" : "";
    return `<li class="${cls}"><span class="pip"></span><b>${D.SESSIONS[s]}</b><span>${note}</span></li>`;
  }).join("");
}

/* ---------- 01 Today's board ---------- */
function boardCell(s, run, prevRun, key) {
  if (!run) return `<td class="none">–</td>`;
  const q = run.quotes[key];
  if (!q) {
    const off = run.all.find(r => r.key === key && r.source === "official");
    const fallback = run.all.find(r => r.key === key && r.source === "rates.my");
    const why = off?.status === "stale" && off.price_time_myt ?
      `dated ${D.dayLabel(off.price_time_myt.slice(0, 10))}` : D.quoteAvailability({ official: off, ratesmy: fallback });
    return `<td class="none" title="No price from today (${D.esc(why)})">–<span class="mv">${D.esc(why)}</span></td>`;
  }
  const buy = price(q), before = prevRun && prevRun.quotes[key] ? price(prevRun.quotes[key]) : null;
  const move = before === null ? "" : buy > before ? `▲ ${(buy - before).toFixed(2)} · ` : buy < before ? `▼ ${(before - buy).toFixed(2)} · ` : "";
  const tags = (q.after_hours === "true" ? `<span class="tag" title="CIMB's evening rate, with a wider spread">eve</span>` : "")
    + (q.source !== "official" ? `<span class="tag" title="Bank page unavailable; price from rates.my">r.my</span>` : "");
  return `<td data-key="${key}" data-s="${s}">${tags}<span class="p">${buy.toFixed(2)}</span><span class="mv">${move}${q.price_time_myt?.length === 10 ? "dated" : q.source === "official" ? "set" : "checked"} ${D.sourceTime(q.price_time_myt)}</span></td>`;
}

function renderBoard(latest) {
  if (!latest) return;
  const now = Date.now(), day = D.boardDay(now), board = todaysBoard();
  const runs = D.SESSION_KEYS.map(s => board[s]);
  const rankedKeys = D.ranked(latest, side).map(q => q.key);
  const keys = [...new Set([...rankedKeys, ...D.SERIES.map(([key]) => key)])];
  const bestPrices = runs.map(run => run ? D.ranked(run, side)[0]?.[side] : null);
  const head = D.SESSION_KEYS.map((s, i) => {
    const r = runs[i];
    return `<th class="${r ? "" : "pending"}">${D.SESSIONS[s]}<small>${D.readingStatus(day, i, now, r).label}</small></th>`;
  }).join("");
  $("board").innerHTML = `<thead><tr><th>Account · RM per gram</th>${head}</tr></thead><tbody>` + keys.map(k =>
    `<tr><td>${who(k)}</td>${D.SESSION_KEYS.map((s, i) => {
      const html = boardCell(s, runs[i], runs.slice(0, i).reverse().find(Boolean), k);
      return runs[i] && runs[i].quotes[k] && price(runs[i].quotes[k]) === bestPrices[i] ? html.replace("<td ", '<td class="low" ') : html;
    }).join("")}</tr>`).join("") + `</tbody>`;
  $("board").querySelectorAll("td[data-key]").forEach(td => {
    const q = board[td.dataset.s].quotes[td.dataset.key];
    hover(td, `${D.NAME[q.key]}, ${D.SESSIONS[td.dataset.s]} reading`, [
      [q.key, "You buy at", rm(+q.bank_sells_rm_g)], [null, "You sell back at", rm(+q.bank_buys_rm_g)],
      [null, "Source date/time", D.sourceTime(q.price_time_myt)], [null, "Source", q.source === "official" ? "Bank page" : "rates.my"]]);
  });
  const missing = D.SERIES.map(s => s[0]).filter(k => !runs.some(r => r && r.quotes[k])).map(k => D.NAME[k]);
  $("board-note").textContent = missing.length ? `No price from today yet: ${missing.join(", ")}.` : "";
}

/* ---------- 02 Ranking + calculator ---------- */
function unquotedAccounts(run) {
  return D.sourceChecks(run).filter(check => !run.quotes[check.key]);
}

function renderRanking(latest) {
  if (!latest) return;
  const list = D.ranked(latest, side), max = Math.max(...list.map(q => q.gapPct), 0.01);
  const proceeds = q => selling ? state.amount * q.sell : D.grams(state.amount, q.buy);
  const format = value => selling ? rm(value) : value.toFixed(3) + " g";
  const bestG = proceeds(list[0]);
  $("rank-sub").textContent = `${D.SESSIONS[latest.session]} reading, ${D.dayLabel(latest.day)}. ${selling ? "How much less each account pays than the highest buyback." : "How much more each account charges than the cheapest."}`;
  $("grams-head").textContent = selling ? `Payout for ${state.amount} g` : `You get for RM${state.amount.toLocaleString("en-MY")}`;
  $("ranking").innerHTML = list.map(q => {
    const g = proceeds(q);
    return `<div class="rank-row" data-key="${q.key}">
      <span class="i">${q.rank}</span>
      <span class="nm">${mark(q.key)}<span class="nm-t">${D.esc(q.name)}</span>${q.evening ? `<span class="tag">eve</span>` : ""}${q.source !== "official" ? `<span class="tag" title="Fallback quote from rates.my">r.my</span>` : ""}</span>
      <span class="gap">${q.gapPct === 0 ? `<span class="best">${bestLabel}</span>` :
        `<span class="track"><span class="bar${D.DASHED[q.key] ? " second" : ""}" style="width:${(q.gapPct / max * 100).toFixed(2)}%;background-color:${color(q.key)}"></span></span><span class="pv num">${pct(q.gapPct)}</span>`}</span>
      <span class="r num price">${rm(q[side])}</span>
      <span class="r num"><b>${format(g)}</b><span class="lost">${q.gapPct > 0 ? "−" + format(bestG - g) : ""}</span></span>
    </div>`;
  }).join("") + unquotedAccounts(latest).map(check => `
    <div class="rank-row no-quote" data-key="${check.key}">
      <span class="i" aria-label="Unranked">—</span>${who(check.key)}
      <span class="quote-availability">${D.quoteAvailability(check)}</span>
      <span class="r num price">—</span><span class="r num">—</span>
    </div>`).join("");
  $("ranking").querySelectorAll(".rank-row:not(.no-quote)").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    hover(row, q.name, [[q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, selling ? "Below highest payout" : "Above cheapest", q.gapPct === 0 ? bestLabel : pct(q.gapPct)], [null, "Source date/time", D.sourceTime(q.priceTime)]]);
  });
}

function wireCalc() {
  const input = $("amount");
  input.value = state.amount.toLocaleString("en-MY");
  const redraw = () => { renderRanking(latestRun()); writeHash(); };
  input.addEventListener("input", () => {
    const v = +input.value.replace(/[^\d.]/g, "");
    if (v > 0 && v < 1e8) { state.amount = v; redraw(); }
  });
  input.addEventListener("blur", () => { input.value = state.amount.toLocaleString("en-MY"); });
  document.querySelectorAll("[data-amt]").forEach(b => b.addEventListener("click", () => {
    state.amount = +b.dataset.amt; input.value = state.amount.toLocaleString("en-MY"); redraw();
  }));
}

/* ---------- 03 Buy, then sell back ---------- */
function renderSpread(latest) {
  if (!latest) return;
  const list = D.ranked(latest, side);
  const lo = Math.min(...list.map(q => q.sell)), hi = Math.max(...list.map(q => q.buy));
  const pad = Math.max((hi - lo) * 0.04, 0.01), a = lo - pad, b = hi + pad, X = v => ((v - a) / (b - a) * 100).toFixed(2) + "%";
  $("spread").innerHTML = [...list].sort((p, q) => p.spreadPct - q.spreadPct).map(q => `
    <div class="db-row" data-key="${q.key}">
      <span class="nm">${mark(q.key)}${D.esc(q.name)}</span>
      <span class="db-track">
        <span class="db-line" style="left:${X(q.sell)};width:calc(${X(q.buy)} - ${X(q.sell)});background:${color(q.key)}"></span>
        <span class="db-dot sell" style="left:${X(q.sell)};border-color:${color(q.key)}"></span>
        <span class="db-dot" style="left:${X(q.buy)};background:${color(q.key)}"></span>
      </span>
      <span class="val num">${q.spreadPct.toFixed(1)}% <span style="color:var(--ink-3)">(${rm(q.buy - q.sell)})</span></span>
    </div>`).join("") + unquotedAccounts(latest).map(check => `
    <div class="db-row no-quote" data-key="${check.key}">
      ${who(check.key)}<span class="quote-availability">${D.quoteAvailability(check)}</span><span class="val">—</span>
    </div>`).join("") +
    `<div class="db-axis"><span></span><span class="ends num"><span>${rm(a)}</span><span>${rm(b)}</span></span><span class="r">spread</span></div>`;
  $("spread").querySelectorAll(".db-row:not(.no-quote)").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    hover(row, q.name, [[q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, "Lost on a same-day round trip", q.spreadPct.toFixed(2) + "%"]]);
  });
}

/* ---------- 05 Best time of day ---------- */
/* ---------- 06 Sources ---------- */
const STATUS_TEXT = { used: "Used", agrees: "Agrees", differs: "Differs", stale: "Old price", estimated: "Estimated" };
function sourceCell(row, other, diagnostic = "Not read") {
  if (!row) return `<td><span class="st missing">${D.esc(diagnostic)}</span></td>`;
  let label = STATUS_TEXT[row.status] || row.status;
  if (other && row.status === "differs") {
    const gap = Math.max(D.gapFromBest(+row.bank_sells_rm_g, +other.bank_sells_rm_g),
      D.gapFromBest(+row.bank_buys_rm_g, +other.bank_buys_rm_g));
    label = `Differs by ${gap.toFixed(2)}%`;
  }
  if (row.status === "stale" && row.price_time_myt) label += `, ${D.dayLabel(row.price_time_myt.slice(0, 10))}`;
  const time = row.price_time_myt ? (row.price_time_myt.length === 10 ? "dated " : row.source === "official" ? "set " : "checked ") + D.sourceTime(row.price_time_myt) : "";
  return `<td><span class="st ${row.status}">${D.esc(label)}</span><span class="t">${rm(price(row))}${time ? " · " + time : ""}</span></td>`;
}

const BANK_SOURCE = {
  uob: "UOB", cimb: "CIMB", "public-bank": "Public Bank", rhb: "RHB", "rhb-igold": "RHB",
  maybank: "Maybank", "maybank-miga-i": "Maybank", hsbc: "HSBC", bsn: "BSN", "bank-islam": "Bank Islam",
  muamalat: "Bank Muamalat", easigold: "Bank Muamalat",
};

function renderSources(latest, failures = {}) {
  if (!latest) return;
  $("src-sub").textContent = `At the ${D.SESSIONS[latest.session]} reading, ${D.dayLabel(latest.day)}, read at ${D.clock(latest.stamp)}. Gold dot: the price that counts.`;
  $("sources").innerHTML = `<thead><tr><th>Account</th><th>Bank's own page</th><th>rates.my</th><th class="r">Counted</th></tr></thead><tbody>` +
    D.sourceChecks(latest).map(c => {
      const q = latest.quotes[c.key];
      return `<tr data-key="${c.key}"><td>${who(c.key)}</td>${sourceCell(c.official, c.ratesmy, c.key === "mbsb-bank" ? "App quote only" : failures[BANK_SOURCE[c.key]])}${sourceCell(c.ratesmy, c.official, failures["rates.my"])}
        <td class="r num">${q ? rm(price(q)) : `<span class="st missing">${D.quoteAvailability(c)}</span>`}</td></tr>`;
    }).join("") + `</tbody>`;
}

/* ---------- Boot ---------- */

// The address is put together here so it is not sitting whole in the page for spam crawlers.
function wireMail() {
  const a = document.getElementById("mail");
  if (!a) return;
  const addr = `${a.dataset.u}@${a.dataset.d}`;
  a.href = `mailto:${addr}?subject=${encodeURIComponent("Gold Sheet")}`;
  a.textContent = addr;
}

function renderGoldReadings(latest, rows) {
  if (!latest) return;
  const board = D.dayBoard(RUNS, latest.day);
  const table = $("gold-readings");
  table.innerHTML = "<thead><tr><th>Bank reading · MYT</th><th>RM/g</th><th>Gold updated · UTC</th><th>FX date</th></tr></thead>";
  const body = table.createTBody();
  for (const slot of D.SESSION_KEYS) {
    const run = board[slot];
    const match = run && rows.findLast(row => row.run_at_myt === run.stamp && row.session === slot);
    const values = [D.SESSIONS[slot] + (run ? " · " + run.stamp : ""), match?.status === "available" ? rm(Number(match.myr_per_gram)) :
      (run ? "Unavailable" : "Awaiting reading"), match?.gold_asof_utc?.slice(0, 19).replace("T", " ") || "—", match?.fx_date || "—"];
    const tr = body.insertRow();
    for (const value of values) tr.insertCell().textContent = value;
  }
}

async function main() {
  wireMail();
  initTip();
  readHash();
  $(side + "-view").setAttribute("aria-current", "page");
  $("board-caption").textContent = selling ? "What the bank pays for one gram. The highest payout in each column is marked." : "What you pay for one gram. The lowest price in each column is marked.";
  if (selling) {
    $("price-heading").textContent = "Sell price";
    $("gap-heading").textContent = "Below highest payout";
    document.querySelector('label[for="amount"]').textContent = "If you sell";
    document.querySelector(".amount span").textContent = "g";
    $("calc-help").textContent = "Payout is grams sold × the displayed buyback rate, before fees. The grey figure is the shortfall against the highest payout. Product tiers and transaction limits apply.";
    document.querySelectorAll("[data-amt]").forEach((button, i) => {
      button.dataset.amt = [1, 5, 10, 20][i];
      button.textContent = button.dataset.amt + " g";
    });
  }
  wireCalc();
  await refreshReadings();
  loadHistory();
  setInterval(() => {
    if (!document.hidden) refreshReadings();
  }, 5 * 60e3);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastAttempt >= 60000) refreshReadings();
  });
  setInterval(() => { renderMast(latestRun()); renderBoard(latestRun()); }, 60e3);
}

let historicalRuns;

function historyRuns() {
  return [...new Map([...historicalRuns, ...RUNS].map(run => [run.stamp + "/" + run.session, run])).values()]
    .sort((a, b) => a.t - b.t);
}

async function getHistory() {
  if (!historicalRuns) {
    const response = await fetch("history/bank-prices.csv", { cache: "no-cache", signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(response.status);
    historicalRuns = D.buildRuns(D.parseCSV(await response.text()));
  }
  return historicalRuns;
}

async function loadHistory() {
  try {
    await getHistory();
    initHistory(state, historyRuns(), writeHash);
  } catch {
    $("hist-cap").textContent = "The chart is temporarily unavailable. You can try the CSV links.";
  }
}

let refreshing = false;
let lastAttempt = 0;

async function refreshReadings() {
  if (refreshing) return;
  refreshing = true;
  lastAttempt = Date.now();
  const previousStamp = latestRun()?.stamp;
  let readings;
  let fallback = false;
  try {
    const res = await fetch("https://api.github.com/repos/sekpinn/malaysia-gold-account-prices/releases/tags/current-readings", { cache: "no-cache", signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    readings = JSON.parse((await res.json()).body).readings;
    if (!Array.isArray(readings) || !readings.length) throw new Error("no published readings");
    const runs = D.buildRuns(readings.flatMap(r => r.quotes.map(q => ({...q, session: r.session, run_at_myt: r.run_at_myt}))));
    if (!runs.some(r => Object.keys(r.quotes).length)) throw new Error("no usable quotes");
    RUNS = runs;
  } catch {
    try {
      if (!RUNS.length) {
        const archive = await getHistory();
        const recent = [...archive].reverse().find(r => Object.keys(r.quotes).length);
        if (!recent) throw new Error("no saved reading");
        RUNS = archive.filter(r => r.day === recent.day);
      }
      fallback = true;
    } catch {
      $("sync-status").textContent = "Waiting for price data. Refresh will retry automatically.";
      return;
    }
  } finally {
    refreshing = false;
  }
  $("sync-status").textContent = fallback ? "Showing the last available reading. Refresh will retry automatically." : "";
  const latest = latestRun();
  if (!fallback) renderGoldReadings(latest, readings.map(r => r.benchmark).filter(Boolean));
  if (!new URLSearchParams(location.hash.slice(1)).get("s") && latest) state.session = latest.session;
  renderMast(latest); renderBoard(latest); renderRanking(latest); renderSpread(latest);
  renderSources(latest, readings?.find(r => r.run_at_myt === latest?.stamp)?.source_failures);
  if (historicalRuns && latest?.stamp !== previousStamp) updateHistory(historyRuns());
}
main();
