// archlang-mep: preliminary electrical and plumbing sheets, setting-out schedules and a
// material take-off for ArchLang floor plans.
import { RULE_PACKS } from "./rules.js";
import { designServices } from "./design.js";
import { buildTakeoff } from "./takeoff.js";
import { buildSheets } from "./sheets.js";
import { applySettings } from "./settings.js";

export { RULE_PACKS } from "./rules.js";
export { servicesPlugins, SYMBOLS, LINES } from "./elements.js";
export { designServices, readPlan, PIN_KINDS } from "./design.js";
export { buildTakeoff } from "./takeoff.js";
export { buildSheets, sheetSource, setoutPlan, compileSheet, withoutPins } from "./sheets.js";
export { takeoffWorkbook } from "./workbook.js";
export { applySettings, checkSettings, describeSettings } from "./settings.js";

/**
 * Everything for one plan: the services design, the take-off (New Zealand rules only) and
 * the sheets. settings are the job's choices (see settings.js and the README); they change
 * the New Zealand rules only.
 */
export function planServices(src, { rules = "nz", settings = null } = {}) {
  if (!RULE_PACKS[rules]) throw new Error("Unknown rule set " + JSON.stringify(rules) + "; choose one of " + Object.keys(RULE_PACKS).join(", "));
  const pack = applySettings(RULE_PACKS[rules], settings);
  const design = designServices(src, pack);
  const takeoff = pack.takeoff ? buildTakeoff(design, pack) : null;
  const sheets = buildSheets(src, design, takeoff);
  return { pack, design, takeoff, sheets };
}
