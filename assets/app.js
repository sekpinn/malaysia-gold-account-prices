// Gold Sheet page. Data rules live in data.js; the history chart in chart.js; helpers in ui.js.
import * as D from "./data.js";
import { $, color, rm, pct, mark, who, initTip, hover } from "./ui.js";
import { initHistory } from "./chart.js";

const state = { session: "am", metric: "price", range: 90, amount: 1000, hidden: new Set() };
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

const todayMYT = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const slotTime = (day, i) => D.toDate(`${day} ${String(D.SCHEDULE_MYT[i][0]).padStart(2, "0")}:${String(D.SCHEDULE_MYT[i][1]).padStart(2, "0")}`);
function todaysBoard() {
  const day = todayMYT();
  const board = D.dayBoard(RUNS, day);
  D.SESSION_KEYS.forEach((slot, i) => {
    const run = board[slot];
    const elapsed = run && run.t - slotTime(day, i);
    if (run && (elapsed < 0 || elapsed >= 160 * 60e3)) board[slot] = null;
  });
  return board;
}
const latestRun = () => [...RUNS].reverse().find(r => Object.keys(r.quotes).length) || null;
const fullDate = day => `${D.weekday(day)}, ${D.dayLabel(day)} ${day.slice(0, 4)}`;
const until = t => { const m = Math.max(0, Math.round((t - Date.now()) / 60e3)); return (m >= 60 ? `${Math.floor(m / 60)}h ` : "") + `${m % 60}m`; };

/* ---------- Masthead ---------- */
function renderMast(latest) {
  if (!latest) { $("dateline").textContent = "Waiting for the first reading."; return; }
  const list = D.ranked(latest), best = list[0], next = list[1], worst = list.at(-1);
  const isToday = latest.day === todayMYT();
  $("dateline").textContent = (isToday ? "" : "Latest readings · ") + fullDate(latest.day);
  $("headline").innerHTML = `${D.esc(best.name)} is the cheapest gold account, at <em>${rm(best.buy)}</em> a gram.`;
  $("standfirst").textContent = `At the ${D.SESSIONS[latest.session]} reading` +
    (next ? `, ${next.name} is ${next.gapPct.toFixed(2)}% dearer and the dearest, ${worst.name}, is ${worst.gapPct.toFixed(2)}% above it.` : ".") +
    " Every price is read from the bank's own page and counted only if it was set today.";
  const board = todaysBoard();
  const upcoming = D.SESSION_KEYS.findIndex((s, i) => !board[s] && slotTime(todayMYT(), i) > Date.now());
  $("readings").innerHTML = D.SESSION_KEYS.map((s, i) => {
    const run = board[s], t = slotTime(todayMYT(), i);
    const cls = run ? (run === latest ? "done latest" : "done") : i === upcoming ? "next" : "";
    const note = run ? `read ${D.clock(run.stamp)}` : t > Date.now() ? `due in ${until(t)}` : "no reading";
    return `<li class="${cls}"><span class="pip"></span><b>${D.SESSIONS[s]}</b><span>${note}</span></li>`;
  }).join("");
}

/* ---------- 01 Today's board ---------- */
function boardCell(day, s, i, run, prevRun, key) {
  if (!run) {
    const t = slotTime(day, i);
    return t > Date.now() ? `<td class="wait">due</td>` : `<td class="none">–</td>`;
  }
  const q = run.quotes[key];
  if (!q) {
    const off = run.all.find(r => r.key === key && r.source === "official");
    const why = off && off.status === "stale" ? `last set ${D.dayLabel(off.price_time_myt.slice(0, 10))}` : "not read";
    return `<td class="none" title="No price from today (${D.esc(why)})">–<span class="mv">${D.esc(why)}</span></td>`;
  }
  const buy = +q.bank_sells_rm_g, before = prevRun && prevRun.quotes[key] ? +prevRun.quotes[key].bank_sells_rm_g : null;
  const move = before === null ? "" : buy > before ? `▲ ${(buy - before).toFixed(2)} · ` : buy < before ? `▼ ${(before - buy).toFixed(2)} · ` : "";
  const tags = (q.after_hours === "true" ? `<span class="tag" title="CIMB's evening rate, with a wider spread">eve</span>` : "")
    + (q.source !== "official" ? `<span class="tag" title="Bank page unavailable; price from rates.my">r.my</span>` : "");
  return `<td data-key="${key}" data-s="${s}">${tags}<span class="p">${buy.toFixed(2)}</span><span class="mv">${move}${q.source === "official" ? "set" : "checked"} ${D.clock(q.price_time_myt)}</span></td>`;
}

function renderBoard(latest) {
  if (!latest) return;
  const day = todayMYT(), board = todaysBoard();
  const runs = D.SESSION_KEYS.map(s => board[s]);
  const keys = D.SERIES.map(s => s[0])
    .sort((a, b) => (latest.quotes[a] ? +latest.quotes[a].bank_sells_rm_g : 1e9) - (latest.quotes[b] ? +latest.quotes[b].bank_sells_rm_g : 1e9));
  const lows = runs.map(r => (r ? Math.min(...keys.filter(k => r.quotes[k]).map(k => +r.quotes[k].bank_sells_rm_g)) : null));
  const head = D.SESSION_KEYS.map((s, i) => {
    const r = runs[i];
    return `<th class="${r ? "" : "pending"}">${D.SESSIONS[s]}<small>${r ? `read ${D.clock(r.stamp)}` : slotTime(day, i) > Date.now() ? `due ${D.clock(`${day} ${String(D.SCHEDULE_MYT[i][0]).padStart(2, "0")}:${String(D.SCHEDULE_MYT[i][1]).padStart(2, "0")}`)}` : "no reading"}</small></th>`;
  }).join("");
  $("board").innerHTML = `<thead><tr><th>Account · RM per gram</th>${head}</tr></thead><tbody>` + keys.map(k =>
    `<tr><td>${who(k)}</td>${D.SESSION_KEYS.map((s, i) => {
      const html = boardCell(day, s, i, runs[i], runs.slice(0, i).reverse().find(Boolean), k);
      return runs[i] && runs[i].quotes[k] && +runs[i].quotes[k].bank_sells_rm_g === lows[i] ? html.replace("<td ", '<td class="low" ') : html;
    }).join("")}</tr>`).join("") + `</tbody>`;
  $("board").querySelectorAll("td[data-key]").forEach(td => {
    const q = board[td.dataset.s].quotes[td.dataset.key];
    hover(td, `${D.NAME[q.key]}, ${D.SESSIONS[td.dataset.s]} reading`, [
      [q.key, "You buy at", rm(+q.bank_sells_rm_g)], [null, "You sell back at", rm(+q.bank_buys_rm_g)],
      [null, "Price set", D.clock(q.price_time_myt)], [null, "Source", q.source === "official" ? "Bank page" : "rates.my"]]);
  });
  const missing = D.SERIES.map(s => s[0]).filter(k => !runs.some(r => r && r.quotes[k])).map(k => D.NAME[k]);
  $("board-note").textContent = missing.length ? `No price from today yet: ${missing.join(", ")}.` : "";
}

/* ---------- 02 Ranking + calculator ---------- */
function renderRanking(latest) {
  if (!latest) return;
  const list = D.ranked(latest), max = Math.max(...list.map(q => q.gapPct), 0.01);
  const bestG = D.grams(state.amount, list[0].buy);
  $("rank-sub").textContent = `${D.SESSIONS[latest.session]} reading, ${D.dayLabel(latest.day)}. How much more each account charges than the cheapest.`;
  $("grams-head").textContent = `You get for RM${state.amount.toLocaleString("en-MY")}`;
  $("ranking").innerHTML = list.map(q => {
    const g = D.grams(state.amount, q.buy);
    return `<div class="rank-row" data-key="${q.key}">
      <span class="i">${q.rank}</span>
      <span class="nm">${mark(q.key)}<span class="nm-t">${D.esc(q.name)}</span>${q.evening ? `<span class="tag">eve</span>` : ""}</span>
      <span class="gap">${q.rank === 1 ? `<span class="best">Cheapest</span>` :
        `<span class="track"><span class="bar${D.DASHED[q.key] ? " second" : ""}" style="width:${(q.gapPct / max * 100).toFixed(2)}%;background-color:${color(q.key)}"></span></span><span class="pv num">${pct(q.gapPct)}</span>`}</span>
      <span class="r num price">${rm(q.buy)}</span>
      <span class="r num"><b>${g.toFixed(3)} g</b><span class="lost">${q.rank > 1 ? "−" + (bestG - g).toFixed(3) : ""}</span></span>
    </div>`;
  }).join("");
  $("ranking").querySelectorAll(".rank-row").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    hover(row, q.name, [[q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, "vs cheapest", q.rank === 1 ? "cheapest" : pct(q.gapPct)], [null, "Price set", D.clock(q.priceTime)]]);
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
  const list = D.ranked(latest);
  const lo = Math.min(...list.map(q => q.sell)), hi = Math.max(...list.map(q => q.buy));
  const pad = (hi - lo) * 0.04, a = lo - pad, b = hi + pad, X = v => ((v - a) / (b - a) * 100).toFixed(2) + "%";
  $("spread").innerHTML = [...list].sort((p, q) => p.spreadPct - q.spreadPct).map(q => `
    <div class="db-row" data-key="${q.key}">
      <span class="nm">${mark(q.key)}${D.esc(q.name)}</span>
      <span class="db-track">
        <span class="db-line" style="left:${X(q.sell)};width:calc(${X(q.buy)} - ${X(q.sell)});background:${color(q.key)}"></span>
        <span class="db-dot sell" style="left:${X(q.sell)};border-color:${color(q.key)}"></span>
        <span class="db-dot" style="left:${X(q.buy)};background:${color(q.key)}"></span>
      </span>
      <span class="val num">${q.spreadPct.toFixed(1)}% <span style="color:var(--ink-3)">(${rm(q.buy - q.sell)})</span></span>
    </div>`).join("") +
    `<div class="db-axis"><span></span><span class="ends num"><span>${rm(a)}</span><span>${rm(b)}</span></span><span class="r">spread</span></div>`;
  $("spread").querySelectorAll(".db-row").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    hover(row, q.name, [[q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, "Lost on a same-day round trip", q.spreadPct.toFixed(2) + "%"]]);
  });
}

/* ---------- 05 Best time of day ---------- */
function renderInsight() {
  const key = "cimb", need = 5, res = D.sessionInsight(RUNS, key, need);
  if (!res) {
    const have = Math.min(D.insightProgress(RUNS, key), need);
    $("insight").innerHTML = `<div class="collecting"><p>This compares the 11:35am, 4pm and 10pm prices once each reading has ${need} days of data. ${have} of ${need} so far.</p>
      <div class="progress">${Array.from({ length: need }, (_, i) => `<i class="${i < have ? "on" : ""}"></i>`).join("")}</div></div>`;
    return;
  }
  const best = Object.entries(res).sort((a, b) => a[1].avg - b[1].avg)[0][0], floor = res[best].avg;
  $("insight").innerHTML = Object.entries(res).map(([s, { avg, evening }]) => `
    <div class="slot ${s === best ? "best" : ""}"><div class="k">${D.SESSIONS[s]} reading${s === best ? " · cheapest on average" : ""}</div>
      <div class="v num">${rm(avg)}</div><div class="n">${s === best ? "best time" : pct((avg / floor - 1) * 100) + " vs best time"}${evening ? " · includes evening rates" : ""}</div></div>`).join("");
}

/* ---------- 06 Sources ---------- */
const STATUS_TEXT = { used: "Used", agrees: "Agrees", differs: "Differs", stale: "Old price", estimated: "Estimated" };
function sourceCell(row, other) {
  if (!row) return `<td><span class="st missing">Not read</span></td>`;
  let label = STATUS_TEXT[row.status] || row.status;
  if (row.status === "differs" && other) label += ` by ${Math.abs((+row.bank_sells_rm_g / +other.bank_sells_rm_g - 1) * 100).toFixed(2)}%`;
  if (row.status === "stale" && row.price_time_myt) label += `, ${D.dayLabel(row.price_time_myt.slice(0, 10))}`;
  const time = row.price_time_myt ? (row.source === "official" ? "set " : "checked ") + D.clock(row.price_time_myt) : "";
  return `<td><span class="st ${row.status}">${D.esc(label)}</span><span class="t">${rm(+row.bank_sells_rm_g)}${time ? " · " + time : ""}</span></td>`;
}

function renderSources(latest) {
  if (!latest) return;
  $("src-sub").textContent = `At the ${D.SESSIONS[latest.session]} reading, ${D.dayLabel(latest.day)}, read at ${D.clock(latest.stamp)}. Gold dot: the price that counts.`;
  $("sources").innerHTML = `<thead><tr><th>Account</th><th>Bank's own page</th><th>rates.my</th><th class="r">Counted</th></tr></thead><tbody>` +
    D.sourceChecks(latest).map(c => {
      const q = latest.quotes[c.key];
      return `<tr><td>${who(c.key)}</td>${sourceCell(c.official, c.ratesmy)}${sourceCell(c.ratesmy, c.official)}
        <td class="r num">${q ? rm(+q.bank_sells_rm_g) : `<span class="st missing">None today</span>`}</td></tr>`;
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

async function main() {
  wireMail();
  initTip();
  readHash();
  wireCalc();
  try {
    const res = await fetch("data/page.csv", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    RUNS = D.buildRuns(D.parseCSV(await res.text()));
  } catch (err) {
    $("dateline").textContent = `Could not load the price data (${err.message}).`;
    return;
  }
  const latest = latestRun();
  if (!new URLSearchParams(location.hash.slice(1)).get("s") && latest) state.session = latest.session;
  renderMast(latest); renderBoard(latest); renderRanking(latest); renderSpread(latest);
  initHistory(state, RUNS, writeHash); renderInsight(); renderSources(latest);
  setInterval(() => { renderMast(latestRun()); renderBoard(latestRun()); }, 60e3);
}
main();
