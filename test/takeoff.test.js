import { test } from "node:test";
import assert from "node:assert/strict";
import { RULE_PACKS, designServices, buildTakeoff, planServices } from "../src/index.js";
import { readFileSync } from "node:fs";

const example = (name = "auckland-home.arch") => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");

const design = designServices(example(), RULE_PACKS.nz);
const takeoff = buildTakeoff(design, RULE_PACKS.nz);
const qty = (trade, item) => takeoff.materials[trade].find((l) => l.item.startsWith(item))?.qty;

test("the example house sets out 71 electrical and 23 plumbing points, numbered in order", () => {
  assert.equal(takeoff.setout.electrical.length, 71);
  assert.equal(takeoff.setout.plumbing.length, 23);
  takeoff.setout.electrical.forEach((r, i) => assert.equal(r.id, "E" + String(i + 1).padStart(2, "0")));
  takeoff.setout.plumbing.forEach((r, i) => assert.equal(r.id, "P" + String(i + 1).padStart(2, "0")));
});

test("quantities for the example house", () => {
  assert.equal(qty("electrical", "LED downlight"), 16);
  assert.equal(qty("electrical", "Double power point"), 21);
  assert.equal(qty("electrical", "Smoke alarm"), 5);
  assert.equal(qty("electrical", "Flush box"), 37);
  assert.deepEqual(
    takeoff.materials.electrical.filter((l) => l.group === "Cable").map((l) => l.qty),
    [125, 150, 15, 10],
  );
  assert.equal(qty("plumbing", "Cold water supply - main"), 4);
  assert.equal(qty("carpentry", "Framing 90x45 SG8 H1.2 - exterior"), 431);
  assert.equal(qty("carpentry", "Framing 90x45 SG8 H1.2 - interior"), 397);
  assert.equal(qty("carpentry", "GIB Standard 10 mm 2400x1200 - walls"), 74);
  assert.equal(qty("carpentry", "GIB Aqualine"), 11);
  assert.equal(qty("carpentry", "GIB Standard 10 mm 2400x1200 - ceilings"), 41);
});

test("open-plan gaps get no lintel and are flagged for an engineer", () => {
  const lintels = takeoff.materials.carpentry.filter((l) => l.item.startsWith("Lintel"));
  assert.ok(lintels.every((l) => !/(5850|3450|1900) mm/.test(l.item)));
  assert.equal(takeoff.checks.filter((c) => c.text.startsWith("Open-plan gap")).length, 3);
});

test("hot and cold points of one fixture are set out apart", () => {
  const basin = takeoff.setout.plumbing.filter((r) => / point - basin$/.test(r.item));
  assert.equal(basin.length, 2);
  assert.notEqual(basin[0].along, basin[1].along);
});

test("items another trade supplies are marked, not priced", () => {
  const others = takeoff.materials.electrical.filter((l) => l.by === "others").map((l) => l.item);
  assert.deepEqual(others.sort(), ["Heat pump, indoor unit", "Heat pump, outdoor unit", "Hot water cylinder connection"]);
});

test("only the New Zealand rules have a take-off", () => {
  for (const id of ["au", "us", "cn"]) {
    assert.throws(() => buildTakeoff(designServices(example(), RULE_PACKS[id]), RULE_PACKS[id]), /nz rules only/);
    assert.equal(planServices(example(id === "cn" ? "auckland-home-zh.arch" : "auckland-home.arch"), { rules: id }).takeoff, null);
  }
});
