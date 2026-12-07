// Chart page. Data logic lives in data.js; this file only draws.
import * as D from "./data.js";

const $ = id => document.getElementById(id);
const color = key => `var(--s${D.SLOT[key]})`;
const rm = v => "RM" + v.toFixed(2);
const pct = v => (v >= 0 ? "+" : "") + v.toFixed(2) + "%";
const dayFmt = t => t.toLocaleDateString("en-MY", { day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });
const timeFmt = t => t.toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });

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

/* ---------- Tooltip (one shared element; content is always escaped) ---------- */
const tip = { el: null };
function showTip(ev, title, rows) {
  tip.el.innerHTML = `<div class="t">${D.esc(title)}</div>` + rows.map(([k, label, value]) =>
    `<div class="r"><span>${k ? `<span class="sw" style="background:${color(k)}"></span>` : ""}${D.esc(label)}</span><span>${D.esc(value)}</span></div>`).join("");
  tip.el.style.display = "block";
  const w = tip.el.offsetWidth, h = tip.el.offsetHeight;
  tip.el.style.left = Math.min(ev.clientX + 14, innerWidth - w - 8) + "px";
  tip.el.style.top = Math.min(ev.clientY + 14, innerHeight - h - 8) + "px";
}
const hideTip = () => { tip.el.style.display = "none"; };

/* ---------- Header + hero ---------- */
function renderHeader(latest) {
  $("updated").textContent = latest ? `Updated ${dayFmt(latest.t)}, ${timeFmt(latest.t)} MYT` : "No data yet";
  const tick = () => {
    const next = D.nextRun(new Date());
    const mins = Math.max(0, Math.round((next - Date.now()) / 60e3));
    $("next").textContent = `Next update ${timeFmt(next)} (in ${mins >= 60 ? Math.floor(mins / 60) + "h " : ""}${mins % 60}m)`;
  };
  tick();
  setInterval(tick, 30e3);
}

function renderHero(latest) {
  if (!latest) { $("bento").innerHTML = `<div class="card hero"><div class="empty">Waiting for the first run.</div></div>`; return; }
  const list = D.ranked(latest), best = list[0], worst = list.at(-1);
  const prev = [...RUNS].reverse().find(r => r.t < latest.t && r.quotes[best.key]);
  const change = prev ? best.buy - +prev.quotes[best.key].bank_sells_rm_g : null;
  const changeText = change === null ? "First reading" :
    change === 0 ? `Unchanged since the ${D.SESSIONS[prev.session]} run` :
      `${change > 0 ? "Up" : "Down"} ${rm(Math.abs(change))} (${pct(change / (best.buy - change) * 100)}) since the ${D.SESSIONS[prev.session]} run`;
  const narrow = [...list].sort((a, b) => a.spreadPct - b.spreadPct)[0];
  const cimb = list.find(q => q.key === "cimb"), uob = list.find(q => q.key === "uob");
  const cimbTile = cimb && uob ? [pct((cimb.buy / uob.buy - 1) * 100), "buy price, CIMB above UOB"]
    : latest.afterHours.has("cimb") ? ["Evening", "on after-hours pricing at this run"] : ["n/a", "no price at this run"];
  $("bento").innerHTML = `
    <article class="card hero" aria-label="Cheapest account">
      <div class="k">Cheapest gold account to buy from (${D.SESSIONS[latest.session]} run)</div>
      <div class="big num">${rm(best.buy)}<span class="muted" style="font-size:.38em;font-weight:600"> / gram</span></div>
      <div class="who"><span class="dot" style="background:${color(best.key)}"></span>${D.esc(best.name)}</div>
      <div class="delta">${D.esc(changeText)}</div>
    </article>
    <article class="card stats" aria-label="Key figures">
      ${statRow("Narrowest spread", D.esc(narrow.name), `${narrow.spreadPct.toFixed(1)}% buy-to-sell gap`, narrow.key)}
      ${statRow(cimb && uob ? "CIMB eGIA vs UOB" : "CIMB eGIA", cimbTile[0], cimbTile[1], "cimb")}
      ${statRow("Dearest vs cheapest", pct(worst.gapPct), `${D.esc(worst.name)} vs ${D.esc(best.name)}`, worst.key)}
    </article>`;
}

const statRow = (label, value, note, key) => `
      <div class="stat-row"><div><div class="k">${label}</div><div class="n">${note}</div></div>
        <div class="v num"><span class="dot" style="background:${color(key)}"></span>${value}</div></div>`;

/* ---------- Ranking + calculator ---------- */
function renderRanking(latest) {
  if (!latest) return;
  const list = D.ranked(latest), max = Math.max(...list.map(q => q.gapPct), 0.01);
  $("rank-sub").textContent = `${D.SESSIONS[latest.session]} run, ${dayFmt(latest.t)}. How much more each account charges than the cheapest.`;
  const bestG = D.grams(state.amount, list[0].buy);
  $("grams-head").textContent = `You get for RM${state.amount.toLocaleString("en-MY")}`;
  $("ranking").innerHTML = list.map(q => {
    const g = D.grams(state.amount, q.buy);
    return `
    <div class="rank-row" data-key="${q.key}">
      <span class="i num">${q.rank}</span>
      <span class="nm"><span class="dot" style="background:${color(q.key)}"></span><span class="nm-t">${D.esc(q.name)}</span></span>
      <span class="gap">${q.rank === 1 ? `<span class="best-pill">Cheapest</span>` :
        `<span class="track"><span class="bar" style="width:${(q.gapPct / max * 100).toFixed(2)}%;background:${color(q.key)}"></span></span><span class="pv num">${pct(q.gapPct)}</span>`}</span>
      <span class="r num price">${rm(q.buy)}</span>
      <span class="r num"><b>${g.toFixed(3)} g</b>${q.rank > 1 ? `<span class="lost">−${(bestG - g).toFixed(3)}</span>` : `<span class="lost"></span>`}</span>
    </div>`;
  }).join("");
  $("ranking").querySelectorAll(".rank-row").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    row.addEventListener("pointermove", ev => showTip(ev, q.name, [
      [q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, "vs cheapest", q.rank === 1 ? "cheapest" : pct(q.gapPct)], [null, "Price time", q.quotedAt]]));
    row.addEventListener("pointerleave", hideTip);
  });
  const ah = [...latest.afterHours].filter(k => !latest.quotes[k]).map(k => D.NAME[k]);
  $("rank-note").textContent = ah.length ? `${ah.join(", ")} left out: on after-hours (evening) pricing at this run.` : "";
}

const renderCalc = latest => renderRanking(latest);

/* ---------- Buy vs sell-back (dumbbell) ---------- */
function renderSpread(latest) {
  if (!latest) return;
  const list = D.ranked(latest);
  const lo = Math.min(...list.map(q => q.sell)), hi = Math.max(...list.map(q => q.buy));
  const pad = (hi - lo) * 0.04, a = lo - pad, b = hi + pad, X = v => ((v - a) / (b - a) * 100).toFixed(2) + "%";
  const sorted = [...list].sort((p, q) => p.spreadPct - q.spreadPct);
  $("spread").innerHTML = sorted.map(q => `
    <div class="db-row" data-key="${q.key}">
      <span class="nm" style="display:flex;align-items:center;gap:8px;font-weight:600;font-size:14px"><span class="dot" style="background:${color(q.key)}"></span>${D.esc(q.name)}</span>
      <span class="db-track">
        <span class="db-line" style="left:${X(q.sell)};width:calc(${X(q.buy)} - ${X(q.sell)});background:${color(q.key)}"></span>
        <span class="db-dot sell" style="left:${X(q.sell)};border-color:${color(q.key)}"></span>
        <span class="db-dot buy" style="left:${X(q.buy)};background:${color(q.key)}"></span>
      </span>
      <span class="val num">${q.spreadPct.toFixed(1)}% <span class="muted">(${rm(q.buy - q.sell)})</span></span>
    </div>`).join("") +
    `<div class="db-axis"><span></span><span class="ends num"><span>${rm(a)}</span><span>${rm(b)}</span></span><span style="text-align:right">spread</span></div>`;
  $("spread").querySelectorAll(".db-row").forEach(row => {
    const q = list.find(x => x.key === row.dataset.key);
    row.addEventListener("pointermove", ev => showTip(ev, q.name, [
      [q.key, "You buy at", rm(q.buy)], [null, "You sell back at", rm(q.sell)],
      [null, "Lost on a same-day round trip", q.spreadPct.toFixed(2) + "%"]]));
    row.addEventListener("pointerleave", hideTip);
  });
}

/* ---------- History (line chart with crosshair) ---------- */
function seg(id, options, key) {
  $(id).innerHTML = "";
  for (const [val, label] of options) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.setAttribute("aria-pressed", String(state[key] === val));
    b.onclick = () => { state[key] = val; renderHistory(); writeHash(); };
    $(id).appendChild(b);
  }
}

function historyValue(run, key) {
  const q = run.quotes[key];
  if (!q) return null;
  if (state.metric === "price") return +q.bank_sells_rm_g;
  const floor = Math.min(...Object.values(run.quotes).map(x => +x.bank_sells_rm_g));
  return (+q.bank_sells_rm_g / floor - 1) * 100;
}

function renderLegend() {
  $("legend").innerHTML = "";
  for (const [key, name] of D.SERIES) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-pressed", String(!state.hidden.has(key)));
    b.innerHTML = `<span class="sw" style="background:${color(key)}"></span>${D.esc(name)}`;
    b.onclick = () => { state.hidden.has(key) ? state.hidden.delete(key) : state.hidden.add(key); renderHistory(); writeHash(); };
    li.appendChild(b); $("legend").appendChild(li);
  }
}

function renderHistory() {
  seg("f-session", Object.entries(D.SESSIONS).map(([k, v]) => [k, v + " run"]), "session");
  seg("f-metric", [["price", "RM / gram"], ["pct", "% above cheapest"]], "metric");
  seg("f-range", [[30, "30 days"], [90, "90 days"], [3650, "All"]], "range");
  renderLegend();
  const cutoff = Date.now() - state.range * 864e5;
  const runs = D.lastRunPerDay(RUNS.filter(r => r.session === state.session && r.t >= cutoff));
  $("hist-cap").textContent = (state.metric === "price" ? "Buy price, RM per gram" : "% above the cheapest account that day")
    + `, ${D.SESSIONS[state.session]} runs`;
  drawLines(runs);
}

function drawLines(runs) {
  const box = $("chart");
  const keys = D.SERIES.map(s => s[0]).filter(k => !state.hidden.has(k));
  const vals = runs.flatMap(r => keys.map(k => historyValue(r, k)).filter(v => v !== null));
  if (!runs.length || !vals.length) {
    box.innerHTML = `<div class="empty">No ${D.SESSIONS[state.session]} runs in this range yet. The log began on 7 Dec 2026 and grows three times a day.</div>`;
    return;
  }
  const W = Math.max(300, Math.round(box.clientWidth || 1000)), narrow = W < 600;
  const H = narrow ? 260 : 380, m = { l: narrow ? 40 : 58, r: 14, t: 10, b: 30 };
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (state.metric === "pct") lo = 0;
  const pad = (hi - lo) * 0.08 || 1;
  const ticks = D.niceTicks(state.metric === "pct" ? 0 : lo - pad, hi + pad);
  const y0 = ticks[0], y1 = ticks.at(-1), t0 = +runs[0].t, t1 = +runs.at(-1).t;
  const X = t => t0 === t1 ? (m.l + W - m.r) / 2 : m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
  const Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const yLab = v => state.metric === "price" ? v.toFixed(0) : v.toFixed(1) + "%";
  const fracs = narrow ? [0, .5, 1] : [0, .25, .5, .75, 1];
  const xt = runs.length <= fracs.length ? runs : fracs.map(f => runs[Math.round(f * (runs.length - 1))]);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of gold buy prices by account over time. The table below lists the latest values.">`;
  s += `<g class="gridlines">${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>`;
  s += `<g class="tick">${ticks.map(v => `<text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${yLab(v)}</text>`).join("")}`;
  s += [...new Set(xt)].map(r => `<text x="${X(+r.t)}" y="${H - 8}" text-anchor="middle">${dayFmt(r.t)}</text>`).join("") + `</g>`;
  s += `<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>`;
  for (const k of keys) {
    const pts = runs.map(r => [X(+r.t), historyValue(r, k)]).filter(p => p[1] !== null).map(([x, v]) => [x, Y(v)]);
    if (pts.length > 1) s += `<path d="M${pts.map(p => p.join(",")).join("L")}" fill="none" stroke="${color(k)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (pts.length <= 3) s += pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${color(k)}" stroke="var(--surface-1)" stroke-width="2"/>`).join("");
  }
  s += `<line id="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--axis)" visibility="hidden"/><g id="hdots"></g>`;
  s += `<rect id="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/></svg>`;
  box.innerHTML = s;
  const svg = box.querySelector("svg"), xh = svg.querySelector("#xh"), dots = svg.querySelector("#hdots");
  svg.querySelector("#hit").addEventListener("pointermove", ev => {
    const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    const loc = p.matrixTransform(svg.getScreenCTM().inverse());
    const run = runs.reduce((a, b) => Math.abs(X(+b.t) - loc.x) < Math.abs(X(+a.t) - loc.x) ? b : a);
    const x = X(+run.t);
    xh.setAttribute("x1", x); xh.setAttribute("x2", x); xh.setAttribute("visibility", "visible");
    const rows = keys.map(k => [k, historyValue(run, k)]).filter(r => r[1] !== null).sort((a, b) => a[1] - b[1]);
    dots.innerHTML = rows.map(([k, v]) => `<circle cx="${x}" cy="${Y(v)}" r="4.5" fill="${color(k)}" stroke="var(--surface-1)" stroke-width="2"/>`).join("");
    showTip(ev, `${dayFmt(run.t)}, ${timeFmt(run.t)} MYT`, rows.map(([k, v]) =>
      [k, D.NAME[k], state.metric === "price" ? rm(v) : (v === 0 ? "cheapest" : pct(v))]));
  });
  svg.querySelector("#hit").addEventListener("pointerleave", () => { hideTip(); xh.setAttribute("visibility", "hidden"); dots.innerHTML = ""; });
}

/* ---------- Best time of day ---------- */
function renderInsight() {
  const key = "cimb", need = 5;
  const res = D.sessionInsight(RUNS, key, need);
  if (!res) {
    const have = Math.min(D.insightProgress(RUNS, key), need);
    $("insight").innerHTML = `<div class="slot" style="grid-column:1/-1"><div class="k">Collecting data</div>
      <div>This card compares the 11:35am, 4pm and 10pm prices once each run has ${need} days of data (${have} of ${need} so far).</div>
      <div class="progress"><span style="width:${(have / need * 100).toFixed(0)}%"></span></div></div>`;
    return;
  }
  const best = Object.entries(res).sort((a, b) => a[1].avg - b[1].avg)[0][0];
  const floor = res[best].avg;
  $("insight").innerHTML = Object.entries(res).map(([s, { avg, evening }]) => `
    <div class="slot ${s === best ? "best" : ""}"><div class="k">${D.SESSIONS[s]} run${s === best ? " · cheapest on average" : ""}</div>
      <div class="v num">${rm(avg)}</div><div class="muted" style="font-size:12.5px">${s === best ? "best slot" : pct((avg / floor - 1) * 100) + " vs best slot"}${evening ? " · includes evening pricing" : ""}</div></div>`).join("");
}

/* ---------- Table ---------- */
function renderTable(latest) {
  if (!latest) return;
  $("table-title").textContent = `Latest run in full · ${dayFmt(latest.t)}, ${timeFmt(latest.t)}`;
  const runDay = latest.stamp.slice(0, 10);
  $("table").innerHTML = `<thead><tr><th>#</th><th>Account</th><th class="r">You buy at</th><th class="r">You sell at</th>
    <th class="r">Spread</th><th class="r">vs cheapest</th><th>Price time</th><th>Source</th></tr></thead><tbody>` +
    D.ranked(latest).map(q => `<tr><td class="num">${q.rank}</td><td><span class="dot" style="background:${color(q.key)}"></span> ${D.esc(q.name)}</td>
      <td class="r">${rm(q.buy)}</td><td class="r">${rm(q.sell)}</td><td class="r">${q.spreadPct.toFixed(1)}%</td>
      <td class="r">${q.rank === 1 ? "cheapest" : pct(q.gapPct)}</td>${(pt => `<td class="${pt.day && pt.day < runDay ? "stale" : ""}" title="${D.esc(q.quotedAt)}">${D.esc(pt.text)}</td>`)(D.priceTime(q.quotedAt))}<td>${q.source === "official" ? "Bank page" : D.esc(q.source)}</td></tr>`).join("") + `</tbody>`;
}

/* ---------- Boot ---------- */
function wireCalc() {
  const input = $("amount");
  input.value = state.amount.toLocaleString("en-MY");
  const set = v => { state.amount = v; input.value = v.toLocaleString("en-MY"); renderCalc(RUNS.at(-1)); writeHash(); };
  input.addEventListener("input", () => {
    const v = +input.value.replace(/[^\d.]/g, "");
    if (v > 0 && v < 1e8) { state.amount = v; renderCalc(RUNS.at(-1)); writeHash(); }
  });
  input.addEventListener("blur", () => set(state.amount));
  document.querySelectorAll("[data-amt]").forEach(b => b.addEventListener("click", () => set(+b.dataset.amt)));
}

async function main() {
  tip.el = $("tip");
  readHash();
  wireCalc();
  try {
    const res = await fetch("data/prices.csv", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    RUNS = D.buildRuns(D.parseCSV(await res.text()));
  } catch (err) {
    $("bento").innerHTML = `<div class="card hero"><div class="empty">Could not load the price data (${D.esc(err.message)}).</div></div>`;
    return;
  }
  const latest = RUNS.at(-1);
  if (!new URLSearchParams(location.hash.slice(1)).get("s") && latest && !RUNS.some(r => r.session === state.session)) state.session = latest.session;
  renderHeader(latest); renderHero(latest); renderRanking(latest);
  renderSpread(latest); renderHistory(); renderInsight(); renderTable(latest);
  let lastW = $("chart").clientWidth, timer = 0;
  new ResizeObserver(() => {
    const w = $("chart").clientWidth;
    if (Math.abs(w - lastW) < 8) return;
    lastW = w; clearTimeout(timer); timer = setTimeout(renderHistory, 120);
  }).observe($("chart"));
}
main();
