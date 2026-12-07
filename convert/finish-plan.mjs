// Finish a plan read from a drawing: hang each door on the jamb its swing was drawn from,
// furnish the rooms by their use (the services layout needs the sinks, WCs and cookers),
// and check that the plan compiles.
//   node convert/finish-plan.mjs <plan.arch> <report.json> <out.arch>
import { readFileSync, writeFileSync } from "node:fs";
import { resolvePlan, doorSwing, finish, compile } from "@chanmeng666/archlang";

const [planPath, reportPath, outPath] = process.argv.slice(2);
let src = readFileSync(planPath, "utf8");
const report = JSON.parse(readFileSync(reportPath, "utf8"));
const hints = report.door_hinges ?? [];
const notes = [];

function doors(text) {
  const { ir, diagnostics } = resolvePlan(text);
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (!ir || errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.code + " " + e.message).join("; "));
  return ir.elements.filter((e) => e.kind === "door");
}

// "near start" follows the host wall's direction, which the drawing does not show, so try
// it and turn the door round where its hinge lands on the wrong jamb.
const lines = src.split("\n");
const doorLines = lines.map((l, i) => [l, i]).filter(([l]) => /^\s*door\b/.test(l)).map(([, i]) => i);
const found = doors(src);
if (found.length !== doorLines.length) throw new Error("door count mismatch");
let flipped = 0;
found.forEach((d, k) => {
  const want = hints[k];
  if (!want || (d.doorKind && d.doorKind !== "hinged")) return;
  const sw = doorSwing(d);
  if (Math.hypot(sw.hinge.x - want[0], sw.hinge.y - want[1]) > 150) {
    const i = doorLines[k];
    lines[i] = lines[i].includes("hinge near start") ? lines[i].replace("hinge near start", "hinge near end") : lines[i].replace("hinge near end", "hinge near start");
    flipped += 1;
  }
});
src = lines.join("\n");
const check = doors(src);
check.forEach((d, k) => {
  const want = hints[k];
  if (!want || (d.doorKind && d.doorKind !== "hinged")) return;
  const sw = doorSwing(d);
  if (Math.hypot(sw.hinge.x - want[0], sw.hinge.y - want[1]) > 150) notes.push("door " + (k + 1) + ": hinge not where it was drawn");
});

const furnished = finish(src, { only: "furnish" });
src = furnished.source;
for (const n of furnished.unresolved) if (n.room) notes.push("room " + n.room + " not furnished: " + n.reason);
const res = compile(src, { noCache: true });
if (res.errors.length) {
  console.error(res.errors.map((e) => e.code + " " + e.message).join("\n"));
  process.exit(1);
}
writeFileSync(outPath, src);
console.log(JSON.stringify({ doors: check.length, turned: flipped, furniture: furnished.changes.filter((c) => c.stage === "furnish").length, warnings: res.warnings.length, notes }));
