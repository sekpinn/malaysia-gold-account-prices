// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import * as d from "../assets/data.js";

const CSV = [
  "run_at_myt,session,key,provider,product,source,bank_sells_rm_g,bank_buys_rm_g,spread_pct,quoted_at,estimated,after_hours",
  '2026-12-07 11:35,am,uob,UOB,GIA,official,494.10,487.60,1.316,"06/12/2026 08:00",false,false',
  '2026-12-07 11:35,am,uob,UOB,GIA,rates.my,494.50,487.60,1.4,"6 Dec, 5:02 PM",false,false',
  '2026-12-07 11:35,am,cimb,CIMB,eGIA,rates.my,495.40,486.00,1.897,"6 Dec 2026, 5:02 PM MYT",false,false',
  '2026-12-07 11:35,am,mbsb-bank,MBSB,x,rates.my,538.96,510.58,5.2,"x",true,false',
  '2026-12-07 11:35,am,bank-islam,Bank Islam,x,rates.my,535.16,510.58,4.6,"x",true,false',
  '2026-12-07 22:00,overnight,cimb,CIMB,eGIA,rates.my,519.60,459.60,11.5,"x",false,true',
  '2026-12-07 22:00,overnight,uob,UOB,GIA,official,496.00,489.50,1.3,"x",false,false',
].join("\n");

test("parseCSV keeps quoted commas", () => {
  const rows = d.parseCSV(CSV);
  assert.equal(rows.length, 7);
  assert.equal(rows[2].quoted_at, "6 Dec 2026, 5:02 PM MYT");
});

test("buildRuns prefers official, drops estimates, remembers after-hours", () => {
  const runs = d.buildRuns(d.parseCSV(CSV));
  assert.equal(runs.length, 2);
  assert.equal(runs[0].quotes.uob.source, "official");
  assert.ok(!runs[0].quotes["bank-islam"]);
  assert.ok(!runs[1].quotes.cimb);
  assert.ok(runs[1].afterHours.has("cimb"));
});

test("ranked gives % above cheapest", () => {
  const [run] = d.buildRuns(d.parseCSV(CSV));
  const r = d.ranked(run);
  assert.deepEqual(r.map(q => q.key), ["uob", "cimb"]);
  assert.equal(r[0].gapPct, 0);
  assert.equal(r[1].gapPct.toFixed(2), "0.26");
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

test("sessionInsight waits for enough days", () => {
  const runs = d.buildRuns(d.parseCSV(CSV));
  assert.equal(d.sessionInsight(runs, "uob"), null);
});

test("sessionInsight counts CIMB evening prices", () => {
  const lines = [CSV.split("\n")[0]];
  for (let day = 1; day <= 5; day++) {
    const dd = String(day).padStart(2, "0");
    lines.push(`2026-12-${dd} 11:35,am,cimb,CIMB,e,rates.my,495,486,1.9,x,false,false`);
    lines.push(`2026-12-${dd} 16:00,afternoon,cimb,CIMB,e,rates.my,496,487,1.9,x,false,false`);
    lines.push(`2026-12-${dd} 22:00,overnight,cimb,CIMB,e,rates.my,519.6,459.6,11.5,x,false,true`);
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

test("priceTime gives every source one format", () => {
  const cases = [
    ["6 Dec 2026, 5:02 PM MYT", "6 Dec, 5:02 pm"],
    ["10:10 am, 7 Dec 2026, Monday", "7 Dec, 10:10 am"],
    ["07 December 2026 12:05 AM", "7 Dec, 12:05 am"],
    ["4 December 2026; 9.30AM", "4 Dec, 9:30 am"],
    ["4 December 2026; 9:00am", "4 Dec, 9:00 am"],
    ["06/12/2026 08:00", "6 Dec, 8:00 am"],
    ["06/12/2026 17:45", "6 Dec, 5:45 pm"],
  ];
  for (const [raw, want] of cases) assert.equal(d.priceTime(raw).text, want, raw);
  assert.equal(d.priceTime("06/12/2026 08:00").day, "2026-12-06");
  assert.deepEqual(d.priceTime("no date here"), { text: "no date here", day: null });
});
