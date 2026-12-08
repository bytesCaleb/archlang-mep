import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RULE_PACKS, designServices, buildTakeoff, applySettings } from "../src/index.js";

const example = readFileSync(new URL("../examples/auckland-home.arch", import.meta.url), "utf8");
const nz = RULE_PACKS.nz;
const design = designServices(example, nz);
const takeoff = buildTakeoff(design, nz);
const supply = design.runs.filter((r) => ["cold", "hot", "tempered"].includes(r.kind));
const near = (a, b, d = 2) => Math.hypot(a.x - b.x, a.y - b.y) < d;
const symbol = (kind) => design.points.find((p) => p.kind === kind && p.trade === "plumbing");
const rows = takeoff.setout.plumbing;

test("supply pipes run along the walls, square to them", () => {
  const walls = design.context.walls.flatMap((w) => {
    const p = w.points;
    return p.slice(0, w.closed ? p.length : p.length - 1).map((a, i) => ({ a, b: p[(i + 1) % p.length], t: w.thickness }));
  });
  // Distance from a point to the nearest wall centre line.
  const off = (p) =>
    Math.min(
      ...walls.map(({ a, b }) => {
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L)));
        return Math.hypot(p.x - (a.x + t * (b.x - a.x)), p.y - (a.y + t * (b.y - a.y)));
      }),
    );
  for (const r of supply.filter((x) => !x.main && x.pts.length > 2)) {
    for (const [a, b] of r.pts.slice(1).map((p, i) => [r.pts[i], p])) assert.ok(Math.abs(a.x - b.x) < 1 || Math.abs(a.y - b.y) < 1, r.kind + " run is not square");
    // Every bend sits in a lane: within 100 + 220 mm of a wall's centre line.
    for (const p of r.pts.slice(1, -1)) assert.ok(off(p) <= 321, r.kind + " bend " + JSON.stringify(p) + " is " + Math.round(off(p)) + " mm from a wall");
  }
});

test("the cold main comes in through the outside wall with an isolating valve, clear of the bathroom floor", () => {
  const main = supply.find((r) => r.main);
  const toby = symbol("toby").p;
  assert.ok(near(main.pts[0], toby));
  const mv = symbol("mv");
  assert.ok(mv, "main isolating valve");
  assert.ok(mv.p.y > 9600 && mv.p.y < 10100, "valve just outside the south wall");
  assert.equal(takeoff.materials.plumbing.find((l) => l.item === "Main isolating valve").qty, 1);
  assert.ok(main.pts.every((p) => p.y > 9000), "the main stops at the wall instead of crossing the house");
});

test("the tempering valve is fed with cold water as well as hot", () => {
  const tv = symbol("tv").p;
  const coldEnds = supply.filter((r) => r.kind === "cold").map((r) => r.pts[0]);
  assert.ok(coldEnds.some((p) => near(p, tv, 120)));
  assert.ok(supply.some((r) => r.kind === "hot" && r.copper && near(r.pts[1], tv)));
});

test("each pipe is sized for what it serves", () => {
  const cold = supply.filter((r) => r.kind === "cold" && !r.main).map((r) => r.size);
  assert.deepEqual([...new Set(cold)].sort(), [15, 20]);
  assert.ok(supply.filter((r) => r.kind === "tempered").every((r) => [10, 15].includes(r.size)));
  // The basin's own 10 mm drop is marked beside its outlet.
  assert.equal(design.points.find((p) => p.kind === "hot_pt" && p.fixture === "basin").tag, "10");
  assert.ok(design.plumbing.some((s) => s.startsWith("mepnote") && s.includes("Unless marked: hot 15, tempered 15 mm")));
});

test("outlets are set out on the wall the fixture backs onto", () => {
  const at = (item) => rows.find((r) => r.item === item);
  assert.deepEqual(["Cold water point - kitchen sink", "Hot water point - kitchen sink"].map((i) => [at(i).surface, at(i).along]), [["South wall", 2980], ["South wall", 3120]]);
  assert.deepEqual([at("Cold water point - WC").surface, at("Cold water point - WC").along], ["East wall", 1830]);
});

test("pipes in the ceiling drop to the outlets; under the floor they rise", () => {
  const metres = (t, item) => t.materials.plumbing.find((l) => l.item === item).qty;
  const floor = applySettings(nz, { waterPipes: { route: "floor" } });
  const low = buildTakeoff(designServices(example, floor), floor);
  assert.ok(metres(low, "Cold water supply, 15 mm") < metres(takeoff, "Cold water supply, 15 mm"));
  assert.ok(designServices(example, floor).plumbing.some((s) => s.includes("under the floor, rising")));
});
