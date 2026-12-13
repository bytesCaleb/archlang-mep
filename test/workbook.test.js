import { test } from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { planServices, takeoffWorkbook } from "../src/index.js";
import { readFileSync } from "node:fs";

const example = (name = "auckland-home.arch") => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");

const { takeoff } = planServices(example());
const files = unzipSync(takeoffWorkbook(takeoff, { project: "Family home, Auckland", generated: "2026-12-07" }));
const xml = (name) => strFromU8(files[name]);
const strings = [...xml("xl/sharedStrings.xml").matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);

test("six sheets, summary first", () => {
  const names = [...xml("xl/workbook.xml").matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ["Summary", "Electrical setting-out", "Plumbing setting-out", "Electrical materials", "Plumbing materials", "Carpentry materials"]);
});

test("every line total multiplies its own row, and carries its result", () => {
  for (const i of [4, 5, 6]) {
    const sheet = xml("xl/worksheets/sheet" + i + ".xml");
    const totals = [...sheet.matchAll(/<c r="E(\d+)"[^>]*><f>IF\(ISNUMBER\(D(\d+)\),B(\d+)\*D(\d+),&quot;&quot;\)<\/f><v>([^<]*)<\/v>/g)];
    assert.ok(totals.length > 5);
    for (const [, row, d1, b, d2] of totals) assert.deepEqual([d1, b, d2], [row, row, row]);
  }
});

test("the summary total is the priced lines: $11,294.43 with the reference prices", () => {
  const summary = xml("xl/worksheets/sheet1.xml");
  assert.match(summary, /<f>SUM\(D11:D13\)<\/f><v>11294.43<\/v>/);
  assert.match(summary, /<hyperlink ref="A11" location="'Electrical materials'!A1"/);
});

test("schedules are frozen under their header and print one page wide", () => {
  const sheet = xml("xl/worksheets/sheet2.xml");
  assert.match(sheet, /<pane xSplit="1" ySplit="4" topLeftCell="B5"/);
  assert.match(sheet, /<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"\/>/);
  assert.ok(strings.includes("E71") && strings.includes("P17"));
});

test("the same take-off gives the same file", () => {
  const a = takeoffWorkbook(takeoff, { project: "P", generated: "2026-12-07" });
  const b = takeoffWorkbook(takeoff, { project: "P", generated: "2026-12-07" });
  assert.deepEqual(a, b);
});

test("the cable table says which circuits are RCD protected", () => {
  const sheet = xml("xl/worksheets/sheet4.xml");
  const at = (s) => strings.indexOf(s);
  assert.ok(at("RCD") >= 0 && at("30 mA") >= 0);
  const cells = (v) => [...sheet.matchAll(new RegExp('<c r="E(\\d+)"[^>]*t="s"><v>' + v + "</v>", "g"))].map((m) => Number(m[1]));
  assert.equal(cells(at("RCD")).length, 1);
  assert.equal(cells(at("30 mA")).length, 5);
  assert.equal(cells(at("-")).length, 3);
});

test("an ampersand in the project's name prints as one in the footer", () => {
  const f = unzipSync(takeoffWorkbook(takeoff, { project: "Smith & Jones", generated: "2026-12-14" }));
  assert.match(strFromU8(f["xl/worksheets/sheet2.xml"]), /<oddFooter>&amp;L&amp;8Smith &amp;&amp; Jones&amp;C/);
});

test("the summary lists the job's settings, or says there are none", () => {
  assert.ok(strings.includes("Job settings") && strings.includes("None: the rule set's defaults"));
  const job = planServices(example(), { settings: { hotWater: { supply: "low" }, drainage: { connectionDepth: 1200, foundationDepth: null } } }).takeoff;
  const f = unzipSync(takeoffWorkbook(job, { project: "P", generated: "2026-12-14" }));
  const s = [...strFromU8(f["xl/sharedStrings.xml"]).matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);
  for (const want of ["Job: hotWater.supply", "low", "Job: drainage.connectionDepth", "1200", "Job: drainage.foundationDepth", "none"]) assert.ok(s.includes(want), want);
  assert.ok(!s.includes("Job settings"));
});
