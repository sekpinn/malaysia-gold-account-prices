// Price history: filters, legend and a line chart with a crosshair. One y-axis, thin lines.
import * as D from "./data.js";
import { $, color, rm, pct, showTip, hideTip } from "./ui.js";

const readingDate = run => Date.parse(run.day);
const dash = key => (D.DASHED[key] ? ' stroke-dasharray="6 4"' : "");
const swatch = key => `<svg width="18" height="8" aria-hidden="true"><line x1="1" x2="17" y1="4" y2="4" stroke="${color(key)}" stroke-width="2.5" stroke-linecap="round"${D.DASHED[key] ? ' stroke-dasharray="4 3"' : ""}/></svg>`;

let ctx = null; // { state, runs, onChange }

function seg(id, options, key) {
  $(id).innerHTML = "";
  for (const [val, label] of options) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.setAttribute("aria-pressed", String(ctx.state[key] === val));
    b.onclick = () => { ctx.state[key] = val; renderHistory(); ctx.onChange(); };
    $(id).appendChild(b);
  }
}

function legend(runs) {
  const quoted = new Set(runs.flatMap(run => Object.keys(run.quotes)));
  $("legend").innerHTML = "";
  for (const [key, name] of D.SERIES) {
    const li = document.createElement("li"), b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-pressed", String(!ctx.state.hidden.has(key)));
    b.disabled = !quoted.has(key);
    b.innerHTML = `${swatch(key)}${D.esc(name)}${b.disabled ? ' <small>No data</small>' : ""}`;
    b.onclick = () => {
      const h = ctx.state.hidden;
      h.has(key) ? h.delete(key) : h.add(key);
      renderHistory(); ctx.onChange();
    };
    li.appendChild(b); $("legend").appendChild(li);
  }
}

function value(run, key) {
  const q = run.quotes[key];
  if (!q) return null;
  const side = ctx.state.side;
  const price = D.quotePrice(q, side);
  if (ctx.state.metric === "price") return price;
  const prices = Object.values(run.quotes).map(x => D.quotePrice(x, side));
  return D.gapFromBest(price, side === "sell" ? Math.max(...prices) : Math.min(...prices));
}

export function renderHistory() {
  const { state } = ctx;
  seg("f-session", D.SESSION_KEYS.map(k => [k, D.SESSIONS[k]]), "session");
  seg("f-metric", [["price", "RM / gram"], ["pct", state.side === "sell" ? "% below highest" : "% above cheapest"]], "metric");
  seg("f-range", [[30, "30 days"], [90, "90 days"], [3650, "All"]], "range");
  const cutoff = Date.now() - state.range * 864e5;
  const runs = D.lastRunPerDay(ctx.runs.filter(r => r.session === state.session && r.t >= cutoff));
  legend(runs);
  $("hist-cap").textContent = (state.metric === "price" ? state.side + " price, RM per gram" : (state.side === "sell" ? "% below highest buyback" : "% above the cheapest account"))
    + `, ${D.SESSIONS[state.session]} reading each day. Dashed lines are a bank's second account.`;
  draw(runs);
}

function draw(runs) {
  const box = $("chart");
  const keys = D.SERIES.map(s => s[0]).filter(k => !ctx.state.hidden.has(k));
  const vals = runs.flatMap(r => keys.map(k => value(r, k)).filter(v => v !== null));
  if (!runs.length || !vals.length) {
    box.innerHTML = `<div class="empty">No ${D.SESSIONS[ctx.state.session]} readings in this range yet. The log began on 7 December 2026 and grows three times a day.</div>`;
    return;
  }
  const W = Math.max(300, Math.round(box.clientWidth || 1000)), narrow = W < 600;
  const H = narrow ? 260 : 360, m = { l: narrow ? 40 : 56, r: 12, t: 10, b: 30 };
  let lo = Math.min(...vals);
  const hi = Math.max(...vals);
  if (ctx.state.metric === "pct") lo = 0;
  const pad = (hi - lo) * 0.08 || 1;
  const ticks = D.niceTicks(ctx.state.metric === "pct" ? 0 : lo - pad, hi + pad);
  const y0 = ticks[0], y1 = ticks.at(-1), t0 = readingDate(runs[0]), t1 = readingDate(runs.at(-1));
  const X = t => (t0 === t1 ? (m.l + W - m.r) / 2 : m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r));
  const Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  const yLab = v => (ctx.state.metric === "price" ? v.toFixed(0) : v.toFixed(1) + "%");
  const fr = narrow ? [0, .5, 1] : [0, .25, .5, .75, 1];
  const xt = runs.length <= fr.length ? runs : fr.map(f => runs[Math.round(f * (runs.length - 1))]);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of gold ${ctx.state.side} prices by account over time. Section 06 lists the latest values.">`;
  s += `<g class="gridlines">${ticks.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join("")}</g>`;
  s += `<g class="tick">${ticks.map(v => `<text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${yLab(v)}</text>`).join("")}`;
  s += [...new Set(xt)].map((r, i, a) => `<text x="${X(readingDate(r))}" y="${H - 8}" text-anchor="${a.length > 1 && i === 0 ? "start" : a.length > 1 && i === a.length - 1 ? "end" : "middle"}">${D.dayLabel(r.day)}</text>`).join("") + `</g>`;
  s += `<line class="baseline" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>`;
  for (const k of keys) {
    const points = runs.flatMap(r => {
      const v = value(r, k);
      return v === null ? [] : [{ day: readingDate(r), y: Y(v) }];
    });
    const pts = points.map(p => [X(p.day), p.y]);
    const consecutive = (first, second) => second?.day - first?.day === 864e5;
    const path = points.map((p, i) => (consecutive(points[i - 1], p) ? "L" : "M") + pts[i].join(",")).join("");
    if (path.includes("L")) s += `<path d="${path}" fill="none" stroke="${color(k)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${dash(k)}/>`;
    const markers = pts.filter((_, i) => pts.length <= 3 ||
      (!consecutive(points[i - 1], points[i]) && !consecutive(points[i], points[i + 1])));
    s += markers.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${D.DASHED[k] ? "var(--paper)" : color(k)}" stroke="${D.DASHED[k] ? color(k) : "var(--paper)"}" stroke-width="2"/>`).join("");
  }
  s += `<line id="xh" y1="${m.t}" y2="${H - m.b}" stroke="var(--axis)" visibility="hidden"/><g id="hdots"></g>`;
  s += `<rect id="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/></svg>`;
  box.innerHTML = s;
  crosshair(box.querySelector("svg"), runs, keys, X, Y);
}

function crosshair(svg, runs, keys, X, Y) {
  const xh = svg.querySelector("#xh"), dots = svg.querySelector("#hdots"), hit = svg.querySelector("#hit");
  hit.addEventListener("pointermove", ev => {
    const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    const loc = p.matrixTransform(svg.getScreenCTM().inverse());
    const run = runs.reduce((a, b) => (Math.abs(X(readingDate(b)) - loc.x) < Math.abs(X(readingDate(a)) - loc.x) ? b : a));
    const x = X(readingDate(run));
    xh.setAttribute("x1", x); xh.setAttribute("x2", x); xh.setAttribute("visibility", "visible");
    const rows = keys.map(k => [k, value(run, k)]).filter(r => r[1] !== null).sort((a, b) => a[1] - b[1]);
    dots.innerHTML = rows.map(([k, v]) => `<circle cx="${x}" cy="${Y(v)}" r="4.5" fill="${color(k)}" stroke="var(--paper)" stroke-width="2"/>`).join("");
    showTip(ev, `${D.dayLabel(run.day)}, ${D.SESSIONS[run.session]} slot · pulled ${run.stamp} MYT`, rows.map(([k, v]) =>
      [k, D.NAME[k], ctx.state.metric === "price" ? rm(v) : (v === 0 ? "best" : pct(v))]));
  });
  hit.addEventListener("pointerleave", () => { hideTip(); xh.setAttribute("visibility", "hidden"); dots.innerHTML = ""; });
}

export function updateHistory(runs) {
  if (!ctx) return;
  ctx.runs = runs;
  renderHistory();
}

export function initHistory(state, runs, onChange) {
  ctx = { state, runs, onChange };
  renderHistory();
  let lastW = $("chart").clientWidth, timer = 0;
  new ResizeObserver(() => {
    const w = $("chart").clientWidth;
    if (Math.abs(w - lastW) < 8) return;
    lastW = w; clearTimeout(timer); timer = setTimeout(renderHistory, 120);
  }).observe($("chart"));
}
