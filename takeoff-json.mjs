// Write the setting-out and take-off data for a plan as JSON.
//   node takeoff-json.mjs <plan.arch> <out.json> [nz|au|us|cn]
import { readFileSync, writeFileSync } from "node:fs";
import { designServices } from "./design.mjs";
import { buildTakeoff } from "./takeoff.mjs";
import { RULE_PACKS } from "./rules.mjs";

const [planPath, outPath, packId = "nz"] = process.argv.slice(2);
const pack = RULE_PACKS[packId];
const src = readFileSync(planPath, "utf8");
const design = designServices(src, pack);
const data = buildTakeoff(design, pack);
const title = /project\s+"([^"]*)"/.exec(src)?.[1] ?? /plan\s+"([^"]*)"/.exec(src)?.[1] ?? "Plan";
writeFileSync(outPath, JSON.stringify({ project: title, generated: new Date().toISOString().slice(0, 10), ...data }, null, 1));
console.log(JSON.stringify({ electricalRows: data.setout.electrical.length, plumbingRows: data.setout.plumbing.length, circuits: data.circuits.length, materials: Object.fromEntries(Object.entries(data.materials).map(([k, v]) => [k, v.length])) }));

