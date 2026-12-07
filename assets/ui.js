// Small shared helpers for drawing. All dynamic text goes through esc().
import * as D from "./data.js";

export const $ = id => document.getElementById(id);
export const color = key => `var(--s${D.SLOT[key]})`;
export const rm = v => "RM" + v.toFixed(2);
export const pct = v => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2) + "%";

// Identity mark: a filled dot, or a ring for a bank's second account (drawn dashed in the chart).
export const mark = key =>
  `<span class="dot${D.DASHED[key] ? " second" : ""}" style="background:${color(key)};color:${color(key)}"></span>`;

export const who = key => `<span class="who">${mark(key)}<span class="nm-t">${D.esc(D.NAME[key])}</span></span>`;

const tip = { el: null };
export function initTip() { tip.el = $("tip"); }

// rows: [key|null, label, value]
export function showTip(ev, title, rows) {
  tip.el.innerHTML = `<div class="t">${D.esc(title)}</div>` + rows.map(([k, label, value]) =>
    `<div class="row"><span>${k ? mark(k) : ""}${D.esc(label)}</span><span>${D.esc(value)}</span></div>`).join("");
  tip.el.style.display = "block";
  const w = tip.el.offsetWidth, h = tip.el.offsetHeight;
  tip.el.style.left = Math.min(ev.clientX + 14, innerWidth - w - 8) + "px";
  tip.el.style.top = Math.min(ev.clientY + 14, innerHeight - h - 8) + "px";
}
export const hideTip = () => { tip.el.style.display = "none"; };

export function hover(el, title, rows) {
  el.addEventListener("pointermove", ev => showTip(ev, title, rows));
  el.addEventListener("pointerleave", hideTip);
}
