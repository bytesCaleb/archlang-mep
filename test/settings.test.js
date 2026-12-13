import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE_PACKS, designServices, buildTakeoff, planServices, applySettings, checkSettings, withoutPins } from "../src/index.js";

const example = readFileSync(new URL("../examples/auckland-home.arch", import.meta.url), "utf8");
const nz = RULE_PACKS.nz;
const run = (settings, src = example) => {
  const pack = applySettings(nz, settings);
  const design = designServices(src, pack);
  return { pack, design, takeoff: buildTakeoff(design, pack) };
};
const checks = (t) => t.takeoff.checks.map((c) => c.text);
const hot = (d, fixture) => d.points.find((p) => p.kind === "hot_pt" && p.fixture === fixture);
// The example with services the plan places itself, before its closing brace.
const placing = (...lines) => example.replace(/\n}\s*$/, "\n" + lines.map((l) => "  " + l).join("\n") + "\n}\n");

test("settings are checked, naming the setting and what it takes", () => {
  assert.throws(() => checkSettings({ drainage: { fall: 40 } }), /unknown setting drainage\.fall; drainage has wasteFall, wcFall, drainFall/);
  assert.throws(() => checkSettings({ drainage: { drainFall: 10 } }), /drainage\.drainFall must be a whole number from 20 to 200, got 10/);
  assert.throws(() => checkSettings({ hotWater: { supply: "tank" } }), /hotWater\.supply must be one of "mains", "low", "header-tank"/);
  assert.throws(() => checkSettings({ pipes: {} }), /unknown section "pipes"/);
  assert.throws(() => checkSettings({ hotWater: { pipeSizes: { sink: 15 } } }), /unknown fixture "sink"/);
  assert.doesNotThrow(() => checkSettings({ drainage: { connectionDepth: null } }));
});

test("settings leave the rule pack itself unchanged and work with the nz rules only", () => {
  const pack = applySettings(nz, { hotWater: { supply: "low" } });
  assert.equal(pack.plumbing.hotWater.pipe.basin, 15);
  assert.equal(nz.plumbing.hotWater.pipe.basin, 10);
  assert.throws(() => applySettings(RULE_PACKS.au, { drainage: { cover: 600 } }), /nz rules only/);
  assert.equal(applySettings(nz, {}), nz);
});

test("the cylinder's supply picks the G12/AS1 Table 4 column", () => {
  const low = run({ hotWater: { supply: "low" } });
  assert.deepEqual([hot(low.design, "basin").size, hot(low.design, "bathtub").size, hot(low.design, "kitchen_sink").size], [15, 20, 20]);
  assert.ok(low.takeoff.materials.plumbing.some((l) => l.item.startsWith("Low pressure valve set")));
  const header = run({ hotWater: { supply: "header-tank" } });
  assert.ok(!header.takeoff.materials.plumbing.some((l) => l.item.startsWith("Temperature/pressure relief valve")));
});

test("pipe sizes can be larger than the table, never smaller", () => {
  assert.equal(hot(run({ hotWater: { pipeSizes: { basin: 15 } } }).design, "basin").size, 15);
  assert.throws(() => applySettings(nz, { hotWater: { pipeSizes: { bathtub: 10 } } }), /smaller than the 15 mm G12\/AS1 Table 4 allows/);
});

test("45 °C buildings and cylinders with a wetback", () => {
  const school = run({ hotWater: { maxTemperature: 45 } });
  assert.equal(school.pack.lines.tempered, "Tempered hot water (45 °C max)");
  assert.ok(school.design.plumbing.some((s) => s.includes("bath, shower and basin 45 °C max")));
  const wetback = run({ hotWater: { temperAll: true } });
  assert.equal(hot(wetback.design, "kitchen_sink").feed, "tempered");
});

test("a known council connection sets the steepest fall that reaches it", () => {
  const t = run({ drainage: { connectionDepth: 800 } });
  const c = t.design.drainage.connection;
  assert.equal(t.design.drainage.fall, Math.ceil(c.run / (800 - 600)));
  assert.ok(t.design.drainage.boundaryDepth <= 800 && t.design.drainage.boundaryDepth > 790);
  assert.ok(checks(t).some((x) => x.startsWith("Laid at 1:" + t.design.drainage.fall + ", the steepest even fall")));
});

test("a connection deeper than a 1:20 drain reaches is taken down at the boundary", () => {
  const t = run({ drainage: { connectionDepth: 1200 } });
  assert.equal(t.design.drainage.fall, 20);
  assert.ok(checks(t).some((x) => /Even at 1:20 the drain arrives 0\.\d\d m deep: take it down the last 0\.\d\d m/.test(x)));
});

test("a connection too shallow for the cover is reported", () => {
  const t = run({ drainage: { connectionDepth: 620 } });
  assert.equal(t.design.drainage.connection.tooShallow, true);
  assert.ok(checks(t).some((x) => x.startsWith("The council connection at 0.62 m is too shallow")));
});

test("on a drain flatter than 1:60 the WC needs its own vent, and the drain a levelling device", () => {
  const t = run({ drainage: { drainFall: 80 } });
  const wc = t.design.discharges.find((d) => d.fixture === "wc");
  assert.deepEqual([wc.vent, wc.ventSize], ["flat", 40]);
  assert.ok(checks(t).some((x) => x.includes("joins a drain flatter than 1:60")));
  assert.ok(checks(t).some((x) => x.includes("verified levelling device")));
});

test("the trench is checked against the foundation depth", () => {
  const t = run({ drainage: { foundationDepth: 600 } });
  assert.ok(checks(t).some((x) => x.includes("clear of the foundation however long the trench stays open")));
  const deep = run({ drainage: { connectionDepth: 1500, foundationDepth: 300 } });
  assert.ok(checks(deep).some((x) => x.includes("move the drain out (drainage.offset)")));
  const unknown = run({});
  assert.ok(checks(unknown).some((x) => x.includes("give drainage.foundationDepth")));
});

test("drains have access points where they join and just inside the boundary", () => {
  const { design } = run({});
  const io = design.points.filter((p) => p.kind === "io");
  const sewer = design.points.find((p) => p.kind === "sewer").p;
  assert.ok(io.some((p) => Math.abs(Math.hypot(p.p.x - sewer.x, p.p.y - sewer.y) - 500) < 1));
  assert.ok(io.some((p) => p.tag === "0.66 m deep"));
});

test("a plan can place the cylinder, toby, boundary connection and gullies", () => {
  const src = placing("mep hwc at (3950, 6050)", "mep toby at (9000, 13000)", "mep sewer at (-2600, 2000)", "mep org at (5000, 10500)");
  const { design } = run({}, src);
  const at = (kind) => design.points.filter((p) => p.kind === kind && p.trade === "plumbing").map((p) => [p.p.x, p.p.y]);
  assert.deepEqual(at("hwc"), [[3950, 6050]]);
  assert.equal(design.hotWater.room, "entry");
  assert.deepEqual(at("toby"), [[9000, 13000]]);
  assert.deepEqual(at("sewer"), [[-2600, 2000]]);
  assert.deepEqual([at("org"), at("gully")], [[[5000, 10500]], []]);
  assert.deepEqual(design.warnings, []);
});

test("the placed symbols come out of the plan before the sheets are drawn", () => {
  const src = placing("mep hwc at (3950, 6050)");
  const { design, sheets } = planServices(src);
  assert.ok(!withoutPins(src, design.pinSpans).includes("mep hwc"));
  const plumbing = sheets.find((s) => s.name === "plumbing").source;
  assert.equal(plumbing.match(/mep hwc /g).length, 1);
});

test("placing goes wrong in ways the plan's author can fix", () => {
  assert.throws(() => run({}, placing("mep hwc at (-5000, -5000)")), /mep hwc at \(-5000,-5000\) is not inside a room/);
  assert.throws(() => run({}, placing("mep hwc at (3950, 6050)", "mep hwc at (4000, 6100)")), /one mep hwc; it has 2/);
  assert.throws(() => run({}, placing("mep light at (1000, 1000)")), /can place only mep hwc, mep toby, mep sewer, mep gully, mep org; it has mep light/);
  assert.throws(() => designServices(placing("mep gully at (5000, 10500)"), RULE_PACKS.us), /United States rules have no gully traps/);
  const far = run({}, placing("mep gully at (5000, 14000)")).design.warnings;
  assert.match(far[0], /mep gully at \(5000,14000\) is 3\.5 m off the drain line/);
});

test("a fall between the table's columns is sized at the next flatter one, and a WC keeps a 100 mm drain", () => {
  // 1:35 is not in G13/AS1 Table 4: the 1:40 column is used, which carries less.
  const waste = run({ drainage: { wasteFall: 35 } }).design.discharges.find((d) => d.fixture === "bathtub");
  assert.deepEqual([waste.size, waste.fall], [40, 35]);
  // G13/AS2 Table 2 lists 100 mm drains to 1:120 only, so at 1:200 the drain is 150 mm.
  const flat = run({ drainage: { drainFall: 200 } });
  assert.deepEqual([flat.design.drainage.size, flat.design.drainage.fall], [150, 200]);
  assert.ok(checks(flat).some((t) => /levelling device/.test(t)));
  // An 80 mm drain is for wastes only: the leg that takes the WC stays 100 mm.
  const legs = run({ drainage: { drainSize: 80 } }).design.drainage.legs.map((l) => l.size).sort();
  assert.deepEqual(legs, [100, 80]);
});
