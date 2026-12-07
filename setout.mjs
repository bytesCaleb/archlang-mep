// Setting-out sheets and take-off data for a plan.
//   node setout.mjs <plan.arch> [out-dir] [nz|au|us|cn]
// Writes takeoff.json (schedules, circuits, materials, checks) and electrical-setout and
// plumbing-setout sheets (PNG and PDF) with each schedule row's number on the drawing.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compile, renderPng, toPdf } from "@chanmeng666/archlang";
import { servicesPlugins } from "./services-plugin.mjs";
import { designServices } from "./design.mjs";
import { buildTakeoff } from "./takeoff.mjs";
import { RULE_PACKS } from "./rules.mjs";
import { sheetSource } from "./sheet.mjs";
import { idStatements } from "./setout-sheet.mjs";

const [planPath, outDir = "out-takeoff", packId = "nz"] = process.argv.slice(2);
const pack = RULE_PACKS[packId];
if (!planPath || !pack) {
  console.error("usage: node setout.mjs <plan.arch> [out-dir] [" + Object.keys(RULE_PACKS).join("|") + "]");
  process.exit(2);
}
const plan = readFileSync(planPath, "utf8");
// Setting-out sheets are A3 portrait at 1:50, so the numbers print large enough to read on
// site; the symbol legend stays on the services sheets and the schedule names every item.
const src = plan.replace(/^(\s*)paper\s+\S+(\s+\w+)?\s*$/m, "$1paper A3 portrait").replace(/^(\s*)scale\s+1:\d+.*$/m, "$1scale 1:50");
const design = designServices(src, pack);
const data = buildTakeoff(design, pack);
mkdirSync(outDir, { recursive: true });

const project = /project\s+"([^"]*)"/.exec(src)?.[1] ?? "Plan";
const strip = (rows) => rows.map(({ at, wasteOutlet, ...row }) => row);
writeFileSync(
  join(outDir, "takeoff.json"),
  JSON.stringify({ project, generated: new Date().toISOString().slice(0, 10), ...data, setout: { electrical: strip(data.setout.electrical), plumbing: strip(data.setout.plumbing) } }, null, 1),
);

const plugins = servicesPlugins();
const report = {};
for (const [name, statements, rows, number] of [
  ["electrical-setout", design.electrical.filter((s) => !s.startsWith("mepnote")), data.setout.electrical, "E-02"],
  ["plumbing-setout", design.plumbing.filter((s) => !s.startsWith("mepnote")), data.setout.plumbing, "P-02"],
]) {
  // Waste outlets have no symbol on the services sheet; mark them so their numbers point at something.
  const marks = rows.filter((r) => r.wasteOutlet).map((r) => "mep waste_pt at (" + Math.round(r.at.x) + "," + Math.round(r.at.y) + ")");
  const base = [...statements, ...marks];
  const { stmts, worst } = idStatements(src, base, number, rows, design.context.walls);
  const source = sheetSource(src, [...base, ...stmts], number);
  writeFileSync(join(outDir, name + ".arch"), source);
  const res = compile(source, { plugins, noCache: true });
  if (res.errors.length) {
    console.error(name, JSON.stringify(res.errors).slice(0, 1000));
    process.exitCode = 1;
    continue;
  }
  writeFileSync(join(outDir, name + ".png"), await renderPng(res.scene, { width: 3000 }));
  writeFileSync(join(outDir, name + ".pdf"), await toPdf(res.scene));
  report[name] = { labels: stmts.length, crowded: worst, warnings: res.warnings.map((w) => w.code).filter((c) => /SCALE|OVERLAP/.test(c ?? "")) };
}
console.log(JSON.stringify(report));
