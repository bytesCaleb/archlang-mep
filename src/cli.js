#!/usr/bin/env node
// archlang-mep <plan.arch> [options]: write the sheets, schedules and take-off for a plan.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { renderPng, toPdf, toDxf } from "@chanmeng666/archlang";
import { planServices, RULE_PACKS, takeoffWorkbook, describeSettings } from "./index.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const FORMATS = ["svg", "png", "pdf", "dxf"];
const HELP = `Usage: archlang-mep <plan.arch> [options]

Draws preliminary electrical and plumbing sheets for an ArchLang plan and, with the
New Zealand rules, setting-out sheets, schedules and a material take-off.

Options:
  -r, --rules <id>       rule set: ${Object.keys(RULE_PACKS).join(", ")} (default nz)
  -s, --settings <file>  the job's choices as JSON: supply, falls, cover, sizes,
                         connection depth (nz rules; see the README)
  -o, --out <dir>        output folder (default ./<plan>-mep)
  -f, --formats <list>   drawing formats, comma-separated: ${FORMATS.join(",")} (default all)
  -h, --help             show this help
  -v, --version          show the version

Writes:
  electrical.*, plumbing.*                   services sheets E-01 and P-01
  electrical-setout.*, plumbing-setout.*     setting-out sheets E-02 and P-02 (nz rules)
  takeoff.json, setout-and-materials.xlsx    schedules, circuits and materials (nz rules)

Preliminary, for discussion with the trades. Not a design and not a compliance check:
electrical and plumbing work is designed and certified by licensed tradespeople.
`;

function fail(message, code = 2) {
  process.stderr.write("archlang-mep: " + message + "\n");
  process.exit(code);
}

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      rules: { type: "string", short: "r", default: "nz" },
      settings: { type: "string", short: "s" },
      out: { type: "string", short: "o" },
      formats: { type: "string", short: "f", default: FORMATS.join(",") },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
} catch (e) {
  fail(e.message + "\n\n" + HELP);
}
const { values: opt, positionals } = args;
if (opt.help) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (opt.version) {
  process.stdout.write(pkg.version + "\n");
  process.exit(0);
}
if (positionals.length !== 1) fail("give one plan file.\n\n" + HELP);
if (!RULE_PACKS[opt.rules]) fail("unknown rule set " + JSON.stringify(opt.rules) + "; choose one of " + Object.keys(RULE_PACKS).join(", "));
const formats = opt.formats.split(",").map((f) => f.trim().toLowerCase()).filter(Boolean);
const unknown = formats.filter((f) => !FORMATS.includes(f));
if (unknown.length || !formats.length) fail("formats must be some of " + FORMATS.join(", "));

const planPath = resolve(positionals[0]);
let src;
try {
  src = readFileSync(planPath, "utf8");
} catch (e) {
  fail("cannot read " + positionals[0] + ": " + e.message);
}
const stem = basename(planPath, extname(planPath));
const outDir = resolve(opt.out ?? stem + "-mep");

let settings = null;
if (opt.settings) {
  try {
    settings = JSON.parse(readFileSync(resolve(opt.settings), "utf8"));
  } catch (e) {
    fail("cannot read settings " + opt.settings + ": " + e.message);
  }
}

let built;
try {
  built = planServices(src, { rules: opt.rules, settings });
} catch (e) {
  fail(e.message, 1);
}
const { pack, design, takeoff, sheets } = built;
const written = [];
const write = (name, data) => {
  writeFileSync(join(outDir, name), data);
  written.push(name);
};

let doing = "create " + outDir;
try {
  mkdirSync(outDir, { recursive: true });
  for (const sheet of sheets) {
    const { svg, scene } = sheet.result;
    for (const f of FORMATS.filter((x) => formats.includes(x))) {
      doing = "write " + sheet.name + "." + f;
      if (f === "svg") write(sheet.name + ".svg", svg);
      if (f === "png") write(sheet.name + ".png", await renderPng(scene, { width: 3000 }));
      if (f === "pdf") write(sheet.name + ".pdf", await toPdf(scene));
      if (f === "dxf") write(sheet.name + ".dxf", toDxf(scene));
    }
  }
  if (takeoff) {
    const project = design.context.project ?? stem;
    const generated = new Date().toLocaleDateString("sv");
    const strip = (rows) => rows.map(({ at, wasteOutlet, ...row }) => row);
    const json = { project, generated, ...takeoff, setout: { electrical: strip(takeoff.setout.electrical), plumbing: strip(takeoff.setout.plumbing) } };
    doing = "write takeoff.json";
    write("takeoff.json", JSON.stringify(json, null, 1) + "\n");
    doing = "write setout-and-materials.xlsx";
    write("setout-and-materials.xlsx", takeoffWorkbook(json, { project, generated }));
  }
} catch (e) {
  fail("cannot " + doing + ": " + e.message + (written.length ? " (" + written.length + " files were written before it)" : ""), 1);
}

const lines = ["Rules: " + pack.name + " (" + pack.sources + ")", "Wrote " + written.length + " files to " + outDir + ":"];
if (settings) lines.splice(1, 0, "Settings: " + describeSettings(settings).join(", "));
for (const name of written) lines.push("  " + name);
if (takeoff) lines.push("Setting-out points: " + takeoff.setout.electrical.length + " electrical, " + takeoff.setout.plumbing.length + " plumbing.");
else lines.push("No setting-out sheets or take-off: they are available with the nz rules only.");
for (const sheet of sheets) {
  if (sheet.crowded?.length) lines.push("Check " + sheet.name + ": numbers " + sheet.crowded.join(", ") + " sit close to other marks.");
}
for (const w of design.warnings) lines.push("Note: " + w);
process.stdout.write(lines.join("\n") + "\n");
