// Build the preliminary electrical and plumbing sheets for an ArchLang plan.
//   node build.mjs <plan.arch> [out-dir] [nz|au|us|cn]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compile, renderPng, toPdf, toDxf } from "@chanmeng666/archlang";
import { servicesPlugins } from "./services-plugin.mjs";
import { designServices } from "./design.mjs";
import { RULE_PACKS } from "./rules.mjs";
import { sheetSource as makeSheet } from "./sheet.mjs";

const [planPath, outDir = "out", packId = "nz"] = process.argv.slice(2);
if (!planPath) {
  console.error("usage: node build.mjs <plan.arch> [out-dir] [" + Object.keys(RULE_PACKS).join("|") + "]");
  process.exit(2);
}
const pack = RULE_PACKS[packId];
if (!pack) {
  console.error("unknown rule pack " + JSON.stringify(packId) + "; choose one of " + Object.keys(RULE_PACKS).join(", "));
  process.exit(2);
}
const src = readFileSync(planPath, "utf8");
const design = designServices(src, pack);
mkdirSync(outDir, { recursive: true });

const sheetSource = (statements, title, number) => makeSheet(src, statements, number);

const plugins = servicesPlugins();
const report = { pack: pack.id, sources: pack.sources, summary: design.summary, sheets: [] };
for (const [name, statements, title, number] of [
  ["electrical", design.electrical, "Electrical (preliminary)", "E-01"],
  ["plumbing", design.plumbing, "Plumbing + drainage (preliminary)", "P-01"],
]) {
  const source = sheetSource(statements, title, number);
  writeFileSync(join(outDir, name + ".arch"), source);
  const res = compile(source, { plugins, noCache: true });
  if (res.errors.length) {
    console.error(name, "errors", JSON.stringify(res.errors, null, 1).slice(0, 2000));
    process.exitCode = 1;
    continue;
  }
  for (const w of res.warnings) if (/THEME|STYLE/.test(w.code ?? "")) console.error(name, "warning", w.code, w.message);
  writeFileSync(join(outDir, name + ".svg"), res.svg);
  writeFileSync(join(outDir, name + ".png"), await renderPng(res.scene, { width: 3000 }));
  writeFileSync(join(outDir, name + ".pdf"), await toPdf(res.scene));
  writeFileSync(join(outDir, name + ".dxf"), toDxf(res.scene));
  report.sheets.push({ name, statements: statements.length, warnings: res.warnings.length });
}
console.log(JSON.stringify(report, null, 1));

