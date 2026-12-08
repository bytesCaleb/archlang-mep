import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE_PACKS, designServices, buildTakeoff } from "../src/index.js";

const example = (name = "auckland-home.arch") => readFileSync(new URL("../examples/" + name, import.meta.url), "utf8");
const nz = RULE_PACKS.nz;
const design = designServices(example(), nz);
const takeoff = buildTakeoff(design, nz);
const hot = (fixture) => design.points.find((p) => p.kind === "hot_pt" && p.fixture === fixture);
const drain = (fixture) => design.discharges.find((d) => d.fixture === fixture);
const material = (item) => takeoff.materials.plumbing.find((l) => l.item.startsWith(item));
const withRules = (change) => ({ ...nz, plumbing: change(nz.plumbing) });

test("bathroom fixtures take tempered water, the kitchen takes it straight from the cylinder", () => {
  assert.deepEqual([hot("basin").feed, hot("bathtub").feed, hot("kitchen_sink").feed], ["tempered", "tempered", "hot"]);
  const valve = design.points.find((p) => p.kind === "tv");
  const cylinder = design.points.find((p) => p.kind === "hwc" && p.trade === "plumbing");
  assert.ok(Math.hypot(valve.p.x - cylinder.p.x, valve.p.y - cylinder.p.y) < 2000);
  assert.equal(material("Tempering valve").qty, 1);
  assert.equal(material("Non-return valve").qty, 2);
  assert.equal(material("Copper pipe 20 mm").qty, 2);
});

test("hot pipes take the G12/AS1 Table 4 size for each fixture", () => {
  assert.deepEqual([hot("basin").size, hot("bathtub").size, hot("kitchen_sink").size], [10, 15, 15]);
  assert.ok(material("Tempered hot water (50 °C max), 10 mm"));
  assert.ok(material("Hot water supply (untempered), 15 mm"));
  assert.ok(design.hotRuns.every((r) => r.length < nz.plumbing.hotWater.maxRun));
});

test("a hot run longer than the table assumes is flagged", () => {
  const rules = withRules((p) => ({ ...p, hotWater: { ...p.hotWater, maxRun: 8000 } }));
  const checks = buildTakeoff(designServices(example(), rules), rules).checks.map((c) => c.text);
  assert.ok(checks.some((t) => t.startsWith("The hot run to the kitchen sink in Kitchen")));
});

test("discharge pipes and the drain are sized from the G13 tables", () => {
  assert.deepEqual(
    ["kitchen_sink", "bathtub", "basin", "wc"].map((f) => [drain(f).du, drain(f).size, drain(f).fall]),
    [[3, 40, 40], [4, 40, 40], [1, 40, 40], [4, 100, 40]],
  );
  assert.equal(design.drainage.du, 12);
  assert.deepEqual([design.drainage.size, design.drainage.fall], [100, 60]);
  assert.deepEqual(design.drainage.typical, { waste: "40 @ 1:40", soil: "100 @ 1:40", drain: "100 @ 1:60" });
});

test("sizes follow the table at the pack's fall", () => {
  const steep = designServices(example(), withRules((p) => ({ ...p, drainage: { ...p.drainage, pipeFall: 20 } })));
  const size = (f) => steep.discharges.find((d) => d.fixture === f).size;
  assert.deepEqual([size("basin"), size("bathtub"), size("kitchen_sink")], [32, 40, 40]);
});

test("a long waste gets its own vent and the main drain an 80 mm open vent", () => {
  assert.deepEqual([drain("basin").vent, drain("basin").ventSize], ["long", 32]);
  assert.ok(design.discharges.filter((d) => d.fixture !== "basin").every((d) => !d.vent));
  const vents = design.points.filter((p) => p.kind === "vent").map((p) => p.vent + " " + p.size).sort();
  assert.deepEqual(vents, ["fixture 32", "main 80"]);
  assert.equal(material("Main drain vent 80 mm").qty, 1);
  assert.equal(material("Fixture vent 32 mm").qty, 1);
});

test("the gully nearest the boundary is the overflow relief gully", () => {
  assert.equal(design.points.filter((p) => p.kind === "org").length, 1);
  assert.equal(design.points.filter((p) => p.kind === "gully").length, 1);
  assert.equal(design.drainage.overflowGully, true);
});

test("invert depths run from the cover at the head down to the boundary", () => {
  assert.equal(design.drainage.headDepth, 500 + 100);
  assert.equal(design.drainage.boundaryDepth, 699);
  assert.ok(takeoff.checks.some((c) => c.text.includes("reaches the boundary 0.70 m deep")));
});

test("the other rule sets keep their unsized layout", () => {
  for (const id of ["au", "us", "cn"]) {
    const d = designServices(example(id === "cn" ? "auckland-home-zh.arch" : "auckland-home.arch"), RULE_PACKS[id]);
    assert.equal(d.drainage, null);
    assert.ok(!d.points.some((p) => ["tv", "vent", "org"].includes(p.kind)), id);
    assert.ok(d.runs.every((r) => r.size === undefined), id);
  }
});
