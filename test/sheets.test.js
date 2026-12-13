import { test } from "node:test";
import assert from "node:assert/strict";
import { planServices, sheetSource, setoutPlan } from "../src/index.js";
import { readFileSync } from "node:fs";

const example = (name = "auckland-home.arch") => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");

test("New Zealand: four sheets, every setting-out number on its drawing once", () => {
  const { sheets, takeoff } = planServices(example());
  assert.deepEqual(sheets.map((s) => s.number), ["E-01", "P-01", "E-02", "P-02"]);
  for (const s of sheets) assert.deepEqual(s.result.errors, []);
  for (const [sheet, rows] of [[sheets[2], takeoff.setout.electrical], [sheets[3], takeoff.setout.plumbing]]) {
    for (const row of rows) assert.equal(sheet.source.split('"' + row.id + '"').length - 1, 1, row.id + " on " + sheet.number);
  }
  assert.deepEqual(sheets[2].crowded, []);
});

test("the other rule sets draw their services sheets", () => {
  for (const [rules, file] of [["au", "auckland-home.arch"], ["us", "auckland-home.arch"], ["cn", "auckland-home-zh.arch"]]) {
    const { sheets } = planServices(example(file), { rules });
    assert.deepEqual(sheets.map((s) => s.number), ["E-01", "P-01"], rules);
    for (const s of sheets) assert.deepEqual(s.result.errors, [], rules + " " + s.name);
  }
});

test("a plan without paper, scale or title still gets them on its sheets", () => {
  const bare = 'plan "Bare" {\n  units mm\n  room id=r at (0,0) size 4000x3000 label "Room" uses office\n  walls from rooms exterior 200 partition 100\n}\n';
  const a3 = setoutPlan(bare);
  assert.match(a3, /paper A3 portrait/);
  assert.match(a3, /scale 1:50/);
  assert.match(sheetSource(bare, [], "E-01"), /title \{ number "E-01" \}/);
  const titled = bare.replace("units mm", 'units mm\n  title { project "Job 12" number "A-01" }');
  const s = sheetSource(titled, [], "E-01");
  assert.match(s, /number "E-01"/);
  assert.doesNotMatch(s, /A-01/);
  assert.deepEqual(planServices(bare).sheets.flatMap((x) => x.result.errors), []);
});

test("a comment after the plan's closing brace does not lose the services", () => {
  const plain = planServices(example()).sheets;
  const commented = planServices(example().replace(/\s*$/, "") + "\n# drawn by hand } \"x\"\n").sheets;
  for (const [i, s] of commented.entries()) {
    assert.deepEqual(s.result.errors, [], s.name);
    assert.match(s.source, /services \(generated, preliminary\)/, s.name);
    assert.equal(s.result.svg.length, plain[i].result.svg.length, s.name);
  }
});

test("a plan whose opening brace is on the next line still gets A3, 1:50 and its theme", () => {
  const bare = 'plan "Bare"\n{\n  units mm\n  room id=r at (0,0) size 4000x3000 label "Room" uses office\n  walls from rooms exterior 200 partition 100\n}\n';
  assert.match(setoutPlan(bare), /paper A3 portrait/);
  assert.match(sheetSource(bare, [], "E-01"), /theme \{/);
  assert.deepEqual(planServices(bare).sheets.flatMap((x) => x.result.errors), []);
});
