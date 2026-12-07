import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, resolvePlan } from "@chanmeng666/archlang";
import { servicesPlugins, SYMBOLS, LINES } from "../src/index.js";

const plugins = servicesPlugins();
const plan = (body) => 'plan "Elements" {\n  units mm\n' + body + "\n}\n";

test("every symbol and run compiles and draws", () => {
  const lines = ['  room id=r at (0,0) size 20000x4000 label "Room" uses office'];
  Object.keys(SYMBOLS).forEach((k, i) => lines.push("  mep " + k + " at (" + (500 + i * 800) + ",1000)"));
  Object.keys(LINES).forEach((k, i) => lines.push("  mepline " + k + " { (" + (500 + i * 800) + ",2500) (" + (500 + i * 800) + ",3500) }"));
  lines.push('  mepnote at (500,3000) bold "Legend"', '  mepid at (900,1400) from (500,1000) "E01"');
  const res = compile(plan(lines.join("\n")), { plugins, noCache: true });
  assert.deepEqual(res.errors, []);
  assert.ok(res.scene.nodes.some((n) => n.layerName === "A-ANNO-SETOUT"), "the setting-out number is drawn");
});

test("an unknown symbol is refused with its name", () => {
  const res = compile(plan('  room id=r at (0,0) size 4000x4000 label "Room" uses office\n  mep socket at (100,100)'), { plugins, noCache: true });
  assert.ok(res.errors.some((e) => /socket/.test(e.message)));
});

test("every element reports its coordinates and drawing cost", () => {
  for (const def of plugins) {
    assert.equal(typeof def.bounds, "function", def.kind + " bounds");
    assert.equal(typeof def.measures, "function", def.kind + " measures");
    assert.equal(typeof def.drawCost, "function", def.kind + " drawCost");
    assert.equal(typeof def.transform, "function", def.kind + " transform");
  }
});

test("elements follow a placed component: moved, turned and mirrored", () => {
  const src = plan(`  component bay() {
    room id=main at (0,0) size 3000x2000 label "Bay" uses office
    mep switch at (2850,1000) rot 90
    mepline switching { (2850,1000) (1500,1000) }
    mepnote at (500,500) "note"
    mepid at (2600,600) from (2850,1000) "E01"
  }
  place bay() as a at (0,0)
  place bay() as b at (5000,0) rotate 90
  place bay() as c at (10000,0) mirror x`);
  const res = compile(src, { plugins, noCache: true });
  assert.deepEqual(res.errors, []);
  const { ir } = resolvePlan(src, { plugins });
  const byId = Object.fromEntries(ir.elements.map((e) => [e.id, e]));
  // The switch faces into its room: -x in the original, -y once turned, +x once mirrored.
  assert.deepEqual([byId["a.switch_1"].at, byId["a.switch_1"].rot], [{ x: 2850, y: 1000 }, 90]);
  assert.deepEqual([byId["b.switch_1"].at, byId["b.switch_1"].rot], [{ x: 4000, y: 2850 }, 180]);
  assert.deepEqual([byId["c.switch_1"].at, byId["c.switch_1"].rot], [{ x: 7150, y: 1000 }, 270]);
  assert.deepEqual(byId["c.switching_1"].points, [{ x: 7150, y: 1000 }, { x: 8500, y: 1000 }]);
  assert.deepEqual(byId["b.mepid_1"].from, byId["b.switch_1"].at);
});

test("drawing is the same every time", () => {
  const src = plan('  room id=r at (0,0) size 4000x3000 label "Room" uses office\n  mep outlet at (2000,2900) rot 180\n  mepline cold { (0,0) (2000,0) (2000,2900) }');
  assert.equal(compile(src, { plugins, noCache: true }).svg, compile(src, { plugins, noCache: true }).svg);
});
