// Lay out services for two plans and compare the setting-out schedules and materials.
//   node convert/compare-services.mjs <original.arch> <recovered.arch>
import { readFileSync } from "node:fs";
import { planServices } from "../src/index.js";

const [a, b] = process.argv.slice(2).map((p) => planServices(readFileSync(p, "utf8")).takeoff);
const key = (r) => [r.room, r.item, r.circuit ?? "", r.surface, r.from, r.along ?? "", r.across ?? "", r.height ?? ""].join(" | ");
for (const trade of ["electrical", "plumbing"]) {
  const ka = a.setout[trade].map(key);
  const kb = b.setout[trade].map(key);
  const same = ka.filter((k) => kb.includes(k)).length;
  console.log(trade + " setting-out: drawing plan " + ka.length + " points, read plan " + kb.length + ", identical " + same);
  for (const k of ka.filter((k) => !kb.includes(k))) console.log("   only in drawing plan: " + k);
  for (const k of kb.filter((k) => !ka.includes(k))) console.log("   only in read plan:    " + k);
}
let lines = 0;
let equal = 0;
for (const trade of ["electrical", "plumbing", "carpentry"]) {
  const qa = new Map(a.materials[trade].map((l) => [l.item, l.qty]));
  const qb = new Map(b.materials[trade].map((l) => [l.item, l.qty]));
  for (const item of new Set([...qa.keys(), ...qb.keys()])) {
    lines += 1;
    if (qa.get(item) === qb.get(item)) equal += 1;
    else console.log("   " + trade + " " + item + ": " + (qa.get(item) ?? "-") + " vs " + (qb.get(item) ?? "-"));
  }
}
console.log("materials: " + equal + " of " + lines + " lines identical");
