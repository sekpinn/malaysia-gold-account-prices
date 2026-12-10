// node --test tests/test_data.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as d from "../assets/data.js";

const HEAD = "run_at_myt,session,key,provider,product,source,bank_sells_rm_g,bank_buys_rm_g,spread_pct,quoted_at,estimated,after_hours,price_time_myt,status";
const CSV = [
  HEAD,
  '2026-12-07 11:36,am,uob,UOB,GIA,official,508.50,502.00,1.278,"07/12/2026 09:26",false,false,2026-12-07 09:26,used',
  '2026-12-07 11:36,am,uob,UOB,GIA,rates.my,508.50,502.00,1.278,"7 Dec 2026, 11:32 AM MYT",false,false,2026-12-07 11:32,agrees',
  '2026-12-07 11:36,am,cimb,CIMB,eGIA,official,510.40,501.00,1.842,"10:10 am, 7 Dec 2026, Monday",false,false,2026-12-07 10:10,used',
  '2026-12-07 11:36,am,bsn,BSN,x,official,528.41,500.41,5.3,"4 December 2026; 9.30AM",false,false,2026-12-04 09:30,stale',
  '2026-12-07 11:36,am,mbsb-bank,MBSB,x,rates.my,538.96,510.58,5.2,"x",true,false,,estimated',
  '2026-12-07 16:02,afternoon,uob,UOB,GIA,official,509.00,502.50,1.277,"07/12/2026 15:40",false,false,2026-12-07 15:40,used',
  '2026-12-07 16:02,afternoon,cimb,CIMB,eGIA,official,509.80,500.40,1.844,"3:30 pm, 7 Dec 2026",false,false,2026-12-07 15:30,used',
  '2026-12-08 00:41,overnight,cimb,CIMB,eGIA,official,519.60,459.60,11.547,"5:10 pm, 7 Dec 2026",false,true,2026-12-07 17:10,used',
  '2026-12-08 00:41,overnight,uob,UOB,GIA,official,509.00,502.50,1.277,"07/12/2026 15:40",false,false,2026-12-07 15:40,used',
].join("\n");

test("parseCSV keeps quoted commas", () => {
  const rows = d.parseCSV(CSV);
  assert.equal(rows.length, 9);
  assert.equal(rows[1].quoted_at, "7 Dec 2026, 11:32 AM MYT");
});

test("buildRuns counts only the prices marked used, and keeps every row for the source check", () => {
  const runs = d.buildRuns(d.parseCSV(CSV));
  assert.equal(runs.length, 3);
  assert.deepEqual(Object.keys(runs[0].quotes).sort(), ["cimb", "uob"]);
  assert.equal(runs[0].quotes.uob.source, "official");
  assert.equal(runs[0].all.length, 5);
});

test("a late 10pm run after midnight belongs to the evening before", () => {
  const runs = d.buildRuns(d.parseCSV(CSV));
  assert.equal(runs[2].day, "2026-12-07");
  const board = d.dayBoard(runs, "2026-12-07");
  assert.equal(board.am.stamp, "2026-12-07 11:36");
  assert.equal(board.afternoon.stamp, "2026-12-07 16:02");
  assert.equal(board.overnight.stamp, "2026-12-08 00:41");
  assert.equal(d.latestDay(runs), "2026-12-07");
});

test("ranked includes the evening rate, flagged", () => {
  const runs = d.buildRuns(d.parseCSV(CSV));
  const r = d.ranked(runs[2]);
  assert.deepEqual(r.map(q => q.key), ["uob", "cimb"]);
  assert.equal(r[1].evening, true);
  assert.equal(d.ranked(runs[0])[1].gapPct.toFixed(2), "0.37");
});

test("sourceChecks pairs each bank page with its rates.my reading", () => {
  const [run] = d.buildRuns(d.parseCSV(CSV));
  const checks = d.sourceChecks(run);
  const uob = checks.find(c => c.key === "uob");
  assert.equal(uob.official.status, "used");
  assert.equal(uob.ratesmy.status, "agrees");
  assert.equal(checks.find(c => c.key === "bsn").official.status, "stale");
  assert.equal(checks.find(c => c.key === "mbsb-bank").ratesmy.status, "estimated");
  assert.deepEqual(checks.map(c => c.key), d.SERIES.map(([key]) => key));
  assert.equal(d.quoteAvailability(checks.find(c => c.key === "hsbc")), "No quote");
  assert.equal(d.quoteAvailability(checks.find(c => c.key === "bsn")), "Old quote");
  assert.equal(d.quoteAvailability(checks.find(c => c.key === "mbsb-bank")), "Estimate only");
  assert.deepEqual(d.ranked(run, "sell").map(q => q.key), ["uob", "cimb"]);
});

test("grams for an amount", () => {
  assert.equal(d.grams(1000, 500), 2);
  assert.equal(d.grams(-5, 500), 0);
});

test("nextRun follows the 11:35 / 16:00 / 22:00 MYT schedule", () => {
  const at = s => new Date(s + "+08:00");
  assert.equal(d.nextRun(at("2026-12-07T03:00:00")).toISOString(), at("2026-12-07T11:35:00").toISOString());
  assert.equal(d.nextRun(at("2026-12-07T12:00:00")).toISOString(), at("2026-12-07T16:00:00").toISOString());
  assert.equal(d.nextRun(at("2026-12-07T22:30:00")).toISOString(), at("2026-12-08T11:35:00").toISOString());
});

test("sessionInsight waits for enough days, then counts evening rates", () => {
  assert.equal(d.sessionInsight(d.buildRuns(d.parseCSV(CSV)), "uob"), null);
  const lines = [HEAD];
  for (let day = 1; day <= 5; day++) {
    const dd = String(day).padStart(2, "0");
    lines.push(`2026-12-${dd} 11:35,am,cimb,CIMB,e,official,495,486,1.9,x,false,false,,used`);
    lines.push(`2026-12-${dd} 16:00,afternoon,cimb,CIMB,e,official,496,487,1.9,x,false,false,,used`);
    lines.push(`2026-12-${dd} 22:00,overnight,cimb,CIMB,e,official,519.6,459.6,11.5,x,false,true,,used`);
  }
  const runs = d.buildRuns(d.parseCSV(lines.join("\n")));
  const res = d.sessionInsight(runs, "cimb");
  assert.equal(res.am.avg, 495);
  assert.equal(res.overnight.avg, 519.6);
  assert.equal(res.overnight.evening, true);
  assert.equal(d.insightProgress(runs, "cimb"), 5);
});

test("esc neutralises markup", () => {
  assert.equal(d.esc('<img src=x onerror="a">'), "&lt;img src=x onerror=&quot;a&quot;&gt;");
});

test("clock formats a stored MYT time", () => {
  assert.equal(d.clock("2026-12-07 09:34"), "9:34 am");
  assert.equal(d.clock("2026-12-07 17:10"), "5:10 pm");
  assert.equal(d.clock("2026-12-07 00:00"), "12:00 am");
  assert.equal(d.dayLabel("2026-12-04"), "4 Dec");
  assert.equal(d.clock(""), "");
});

test("niceTicks always covers the highest value", () => {
  for (const [lo, hi] of [[491.2, 536.0], [500, 530], [0, 4.88], [508.5, 508.5]]) {
    const t = d.niceTicks(lo, hi);
    assert.ok(t[0] <= lo && t.at(-1) >= hi, `${lo}-${hi}: ${t}`);
  }
});

test("sell ranks the highest bid first and measures the shortfall against it", () => {
  const [run] = d.buildRuns(d.parseCSV(CSV));
  run.quotes.cimb.bank_buys_rm_g = "503";
  assert.equal(d.ranked(run)[0].key, "uob");
  const [first, second] = d.ranked(run, "sell");
  assert.equal(first.key, "cimb");
  assert.equal(first.gapPct, 0);
  assert.equal(second.gapPct, 1 / 503 * 100);
  assert.equal(d.sessionInsight([run, {...run, session: "afternoon"}, {...run, session: "overnight"}],
    "cimb", 1, "sell").am.avg, 503);
});

test("a delayed retry keeps the scheduled slot and shows its real pull time", () => {
  const day = "2026-12-09";
  const time = stamp => +d.toDate(stamp);
  assert.equal(d.readingStatus(day, 0, time(day + " 12:25"), null).label, "retry at 12:35 pm");
  assert.equal(d.readingStatus(day, 1, time(day + " 18:39"), null).state, "waiting");
  assert.equal(d.readingStatus(day, 1, time(day + " 18:50"), null).state, "missed");
  assert.equal(d.readingStatus(day, 2, time(day + " 23:45"), null).label, "retry at 12:00 am next day");
  assert.equal(d.boardDay(time("2026-12-10 00:39")), day);
  assert.equal(d.readingStatus(day, 2, time("2026-12-10 00:39"),
    { stamp: "2026-12-10 00:39" }).label, "read 12:39 am next day");
  assert.equal(d.boardDay(time("2026-12-10 00:50")), "2026-12-10");
});
