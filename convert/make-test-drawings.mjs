// Draw the example house the way a client would hand it over: a vector PDF and a PNG scan.
//   node convert/make-test-drawings.mjs <plan.arch> <out-dir>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { compile, toPdf, renderPng } from "@chanmeng666/archlang";

const [planPath, outDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const res = compile(readFileSync(planPath, "utf8"), { noCache: true });
if (res.errors.length) throw new Error(JSON.stringify(res.errors));
writeFileSync(join(outDir, "plan.pdf"), await toPdf(res.scene));
writeFileSync(join(outDir, "plan.png"), await renderPng(res.scene, { width: 3508 }));
console.log("ok", res.scene.width, res.scene.height, res.scene.scale);
