// archlang-mep: preliminary electrical and plumbing sheets, setting-out schedules and a
// material take-off for ArchLang floor plans.
import { RULE_PACKS } from "./rules.js";
import { designServices } from "./design.js";
import { buildTakeoff } from "./takeoff.js";
import { buildSheets } from "./sheets.js";

export { RULE_PACKS } from "./rules.js";
export { servicesPlugins, SYMBOLS, LINES } from "./elements.js";
export { designServices, readPlan } from "./design.js";
export { buildTakeoff } from "./takeoff.js";
export { buildSheets, sheetSource, setoutPlan, compileSheet } from "./sheets.js";
export { takeoffWorkbook } from "./workbook.js";

/**
 * Everything for one plan: the services design, the take-off (New Zealand rules only) and
 * the sheets. See the README for each part.
 */
export function planServices(src, { rules = "nz" } = {}) {
  const pack = RULE_PACKS[rules];
  if (!pack) throw new Error("Unknown rule set " + JSON.stringify(rules) + "; choose one of " + Object.keys(RULE_PACKS).join(", "));
  const design = designServices(src, pack);
  const takeoff = pack.takeoff ? buildTakeoff(design, pack) : null;
  const sheets = buildSheets(src, design, takeoff);
  return { pack, design, takeoff, sheets };
}
