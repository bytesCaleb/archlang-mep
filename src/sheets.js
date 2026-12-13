// The drawings for a plan: the services sheets (E-01 electrical, P-01 plumbing) on the
// plan's own paper and scale, and the setting-out sheets (E-02, P-02) on A3 portrait at
// 1:50 with each schedule row's number beside its point.
import { compile } from "@chanmeng666/archlang";
import { servicesPlugins } from "./elements.js";
import { labelStatements } from "./labels.js";

const PLUGINS = servicesPlugins();

// A services sheet keeps the walls, doors, windows and fixtures, greyed back so the
// services read first, and drops the room dimensions and schedules that would crowd it.
export const FADED = {
  wallStroke: "#7c7c7c",
  pocheBase: "#efedea",
  pocheHatch: "#d6d2cc",
  roomFill: "#ffffff",
  roomLabel: "#555555",
  areaLabel: "#a3a3a3",
  furnitureStroke: "#cfcac2",
  furnitureFill: "#fbfaf8",
  furnitureLabel: "#c4bfb7",
  doorLeaf: "#9a9a9a",
  windowPane: "#9fb6cf",
  outdoorStroke: "#c9c4ba",
};

// The plan's opening line, with its brace on the same line or the next.
const HEADER = /^[ \t]*plan\s+"[^"]*"\s*\{/m;

/** Put a plan-level setting just inside the plan's opening line. */
function addSetting(src, line) {
  if (!HEADER.test(src)) throw new Error("Cannot find the plan's opening line (plan \"<name>\" {) to add " + JSON.stringify(line.split(" ")[0]) + " to.");
  return src.replace(HEADER, (m) => m + "\n  " + line);
}

/**
 * Where the plan's closing brace is: the last "}" outside strings and # comments, so
 * comments after the plan do not hide it.
 */
export function closingBrace(src) {
  let last = -1;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "#") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (ch === '"') {
      for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === "\\") i++;
    } else if (ch === "}") last = i;
  }
  if (last < 0) throw new Error("Cannot find the plan's closing \"}\" to add the services to.");
  return last;
}

/** Replace a plan-level setting, or add it when the plan has none. */
function setSetting(src, keyword, line) {
  const re = new RegExp("^(\\s*)" + keyword + "\\b.*$", "m");
  return re.test(src) ? src.replace(re, (m, indent) => indent + line) : addSetting(src, line);
}

/** Stamp the drawing number into the title block, adding one when the plan has none. */
function withNumber(src, number) {
  const n = JSON.stringify(number);
  const block = /(^\s*title\s*\{)([^}]*)\}/m;
  const m = block.exec(src);
  if (!m) return /^\s*title\b/m.test(src) ? src : addSetting(src, "title { number " + n + " }");
  const body = /\bnumber\s+"[^"]*"/.test(m[2]) ? m[2].replace(/\bnumber\s+"[^"]*"/, "number " + n) : m[2].replace(/\s*$/, " number " + n + " ");
  return src.replace(block, m[1] + body + "}");
}

/** The plan as a services sheet, with generated statements added before its closing brace. */
export function sheetSource(src, statements, number) {
  let s = src
    .replace(/^\s*dims auto.*$/gm, "")
    .replace(/^\s*schedule rooms.*$/gm, "")
    .replace(/^\s*legend.*$/gm, "");
  if (!/^\s*theme\b/m.test(s)) s = addSetting(s, "theme { " + Object.entries(FADED).map(([k, v]) => k + ": " + JSON.stringify(v)).join(" ") + " }");
  s = withNumber(s, number);
  const body = statements.map((x) => "  " + x).join("\n");
  const end = closingBrace(s);
  return s.slice(0, end).replace(/\s*$/, "") + "\n\n  # ---- services (generated, preliminary) ----\n" + body + "\n" + s.slice(end);
}

/** The plan on A3 portrait at 1:50, so setting-out numbers print large enough to read on site. */
export function setoutPlan(src) {
  return setSetting(setSetting(src, "paper", "paper A3 portrait"), "scale", "scale 1:50");
}

/** Compile a sheet with the services elements, failing loudly on any error. */
export function compileSheet(source, name = "sheet") {
  const result = compile(source, { plugins: PLUGINS, noCache: true });
  if (result.errors.length) throw new Error("The " + name + " sheet does not compile: " + result.errors.map((e) => e.code + " " + e.message).join("; "));
  return result;
}

/**
 * The services sheets, and the setting-out sheets when a take-off is given.
 * Each sheet is { name, number, source, result } where result is ArchLang's compile()
 * result (svg, scene, warnings); setting-out sheets add crowded: numbers that found no
 * clear spot.
 */
export function buildSheets(src, design, takeoff = null) {
  // Symbols the plan placed itself are drawn by the design where it put them.
  src = withoutPins(src, design.pinSpans);
  const sheets = [];
  for (const [name, number, statements] of [
    ["electrical", "E-01", design.electrical],
    ["plumbing", "P-01", design.plumbing],
  ]) {
    const source = sheetSource(src, statements, number);
    sheets.push({ name, number, source, result: compileSheet(source, name) });
  }
  if (!takeoff) return sheets;

  const a3 = setoutPlan(src);
  for (const [name, number, statements, rows] of [
    ["electrical-setout", "E-02", design.electrical, takeoff.setout.electrical],
    ["plumbing-setout", "P-02", design.plumbing, takeoff.setout.plumbing],
  ]) {
    // The legend stays on the services sheets; the schedule names every item. Waste outlets
    // have no symbol of their own, so mark them for their numbers to point at.
    const marks = rows.filter((r) => r.wasteOutlet).map((r) => "mep waste_pt at (" + Math.round(r.at.x) + "," + Math.round(r.at.y) + ")");
    const base = [...statements.filter((s) => !s.startsWith("mepnote")), ...marks];
    const drawn = compileSheet(sheetSource(a3, base, number), name);
    const { statements: ids, crowded } = labelStatements(drawn.scene, rows, design.context.walls);
    const source = sheetSource(a3, [...base, ...ids], number);
    sheets.push({ name, number, source, result: compileSheet(source, name), crowded });
  }
  return sheets;
}

/** The plan without the services symbols it places itself (spans from readPlan). */
export function withoutPins(src, spans = []) {
  let s = src;
  for (const { start, end } of [...spans].sort((a, b) => b.start - a.start)) s = s.slice(0, start) + s.slice(end);
  return s;
}
