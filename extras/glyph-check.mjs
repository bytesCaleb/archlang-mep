import { renderPngFromSvg } from "@chanmeng666/archlang";
import { RULE_PACKS } from "../src/rules.js";
import { createHash } from "node:crypto";
const c = RULE_PACKS.cn;
const all = JSON.stringify([c.sources, c.circuits.names, c.tags, c.symbols, c.lines, c.fixtures, c.text.electricalNotes, c.text.plumbingNotes, c.text.electricalTitle, c.text.plumbingTitle, c.text.circuitHeading, c.text.fixturesHeading, c.text.toSewer, "个配电箱热水室外客厅餐厅卧室走廊厨房门厅卫生间露台三房示例检查井"]);
const extra = process.argv[3] ?? "";
const chars = [...new Set([...(all + extra)].filter((ch) => ch.codePointAt(0) > 127))];
const family = process.argv[2] ?? "Helvetica";
const render = async (ch) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><text x="4" y="30" font-size="28" font-family="' + family + '">' + ch + "</text></svg>";
  return createHash("sha1").update(await renderPngFromSvg(svg)).digest("hex");
};
// A string that forces the CJK font to load, plus a private-use character nothing covers.
const tofu = await render("\uE000中");
const tofuOnly = await render("\uE000");
const bad = [];
for (const ch of chars) {
  const h = await render(ch + "中");
  const ref = await render("\uE000中");
  if (h === ref) bad.push(ch);
}
console.log("checked", chars.length, "same-as-tofu:", bad.join(""));

