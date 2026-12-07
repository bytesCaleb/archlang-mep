// Compare a plan read from a drawing with the plan the drawing was made from.
//   node convert/compare.mjs <original.arch> <recovered.arch> [--json out.json]
// Rooms are matched by name, everything else by kind and nearest position. Within 50 mm
// counts as the same.
import { readFileSync, writeFileSync } from "node:fs";
import { resolvePlan, doorSwing } from "@chanmeng666/archlang";

const [origPath, recPath, flag, jsonPath] = process.argv.slice(2);
const TOL = 50;

function read(path) {
  const { ir, diagnostics } = resolvePlan(readFileSync(path, "utf8"));
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (!ir || errors.length) throw new Error(path + " does not compile: " + errors.map((e) => e.code + " " + e.message).join("; "));
  const els = ir.elements;
  const rooms = els.filter((e) => e.kind === "room").map((e) => ({ label: e.label, x: e.at.x, y: e.at.y, w: e.size.w, h: e.size.h, uses: e.uses }));
  const holes = els
    .filter((e) => ["door", "window", "opening"].includes(e.kind))
    .map((e) => {
      const kind = e.kind === "door" ? (e.doorKind && e.doorKind !== "hinged" ? "door " + e.doorKind : "door") : e.kind;
      const sw = kind === "door" ? doorSwing(e) : null;
      return { kind, x: e.at.x, y: e.at.y, width: e.width, hinge: sw?.hinge, leafEnd: sw?.leafEnd };
    });
  const outdoor = els.filter((e) => e.kind === "outdoor").map((e) => ({ label: e.label, x: e.at?.x, y: e.at?.y, w: e.size?.w, h: e.size?.h }));
  const walls = ir.walls.map((w) => ({ category: w.category, thickness: w.thickness }));
  const fixtures = els
    .filter((e) => e.kind === "furniture" && WET.has(e.category))
    .map((e) => ({ category: e.category, x: e.at.x + e.size.w / 2, y: e.at.y + e.size.h / 2, w: e.size.w, h: e.size.h }));
  return { rooms, holes, outdoor, walls, fixtures };
}

const WET = new Set(["kitchen_sink", "stove", "fridge", "counter", "dishwasher", "bathtub", "shower", "basin", "vanity", "wc", "washer", "laundry_sink"]);

const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a, b) => Math.abs(a - b) <= TOL;
const A = read(origPath);
const B = read(recPath);
const rows = [];
let ok = 0;
let total = 0;
const check = (what, good, detail) => {
  total += 1;
  if (good) ok += 1;
  rows.push({ what, good, detail });
};

for (const r of A.rooms) {
  const m = B.rooms.find((x) => x.label === r.label);
  if (!m) check("Room " + r.label, false, "not found");
  else {
    const good = same(r.x, m.x) && same(r.y, m.y) && same(r.w, m.w) && same(r.h, m.h) && r.uses.join() === m.uses.join();
    check("Room " + r.label, good, good ? r.w + " x " + r.h : "drawing " + [r.x, r.y, r.w, r.h].join(",") + " " + r.uses.join("+") + "; read " + [m.x, m.y, m.w, m.h].join(",") + " " + m.uses.join("+"));
  }
}
for (const r of B.rooms) if (!A.rooms.some((x) => x.label === r.label)) check("Room " + r.label, false, "extra room read");
for (const cat of ["exterior", "partition"]) {
  const ta = A.walls.find((w) => w.category === cat)?.thickness;
  const tb = B.walls.find((w) => w.category === cat)?.thickness;
  check("Wall " + cat, ta === tb, ta === tb ? ta + " mm" : "drawing " + ta + ", read " + tb);
}
const used = new Set();
for (const h of A.holes) {
  const cands = B.holes.filter((x, i) => !used.has(i) && x.kind === h.kind).map((x) => [near(h, x), x]);
  cands.sort((p, q) => p[0] - q[0]);
  const what = h.kind[0].toUpperCase() + h.kind.slice(1) + " at (" + h.x + "," + h.y + ")";
  if (!cands.length || cands[0][0] > 300) {
    check(what, false, "not found" + (B.holes.some((x) => near(h, x) < 300) ? " (read as " + B.holes.find((x) => near(h, x) < 300).kind + ")" : ""));
    continue;
  }
  const m = cands[0][1];
  used.add(B.holes.indexOf(m));
  let good = cands[0][0] <= TOL && same(h.width, m.width);
  let detail = h.width + " wide";
  if (!good) detail = "drawing " + h.width + " wide at (" + h.x + "," + h.y + "); read " + m.width + " at (" + m.x + "," + m.y + ")";
  if (h.hinge && m.hinge) {
    const swingOk = near(h.hinge, m.hinge) <= TOL && near(h.leafEnd, m.leafEnd) <= TOL;
    if (!swingOk) detail += "; swing differs";
    else detail += ", same hinge and swing";
    good = good && swingOk;
  }
  check(what, good, detail);
}
B.holes.forEach((x, i) => {
  if (!used.has(i)) check(x.kind + " at (" + x.x + "," + x.y + ")", false, "extra, not on the drawing's plan");
});
for (const o of A.outdoor) {
  const m = B.outdoor.find((x) => x.label === o.label);
  const good = m && same(o.x, m.x) && same(o.y, m.y) && same(o.w, m.w) && same(o.h, m.h);
  check("Outdoor " + o.label, !!good, m ? (good ? o.w + " x " + o.h : "drawing " + [o.x, o.y, o.w, o.h].join(",") + "; read " + [m.x, m.y, m.w, m.h].join(",")) : "not found");
}
const usedF = new Set();
for (const f of A.fixtures) {
  const cands = B.fixtures.map((x, i) => [near(f, x), x, i]).filter(([, x, i]) => x.category === f.category && !usedF.has(i)).sort((p, q) => p[0] - q[0]);
  const what = "Fixture " + f.category;
  if (!cands.length) {
    check(what, false, "not found");
    continue;
  }
  const [d, m, i] = cands[0];
  usedF.add(i);
  const good = d <= TOL && same(Math.max(f.w, f.h), Math.max(m.w, m.h)) && same(Math.min(f.w, f.h), Math.min(m.w, m.h));
  check(what, good, good ? "same place" : "drawing centre (" + f.x + "," + f.y + ") " + f.w + "x" + f.h + "; read (" + m.x + "," + m.y + ") " + m.w + "x" + m.h);
}
B.fixtures.forEach((x, i) => {
  if (!usedF.has(i)) check("Fixture " + x.category, false, "extra");
});

const result = { matched: ok, total, rows };
if (flag === "--json" && jsonPath) writeFileSync(jsonPath, JSON.stringify(result, null, 1));
for (const r of rows) console.log((r.good ? "  ok   " : "  DIFF ") + r.what + ": " + r.detail);
console.log(ok + " of " + total + " match");
