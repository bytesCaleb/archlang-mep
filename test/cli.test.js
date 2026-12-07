import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = new URL("../src/cli.js", import.meta.url).pathname;
const plan = new URL("../examples/auckland-home.arch", import.meta.url).pathname;
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("writes the sheets, the take-off and the workbook", () => {
  const out = mkdtempSync(join(tmpdir(), "archlang-mep-"));
  try {
    const r = run(plan, "-o", out, "-f", "svg,pdf");
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readdirSync(out).sort(), [
      "electrical-setout.pdf", "electrical-setout.svg", "electrical.pdf", "electrical.svg",
      "plumbing-setout.pdf", "plumbing-setout.svg", "plumbing.pdf", "plumbing.svg",
      "setout-and-materials.xlsx", "takeoff.json",
    ]);
    assert.match(r.stdout, /71 electrical, 17 plumbing/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("explains a wrong rule set or a missing plan", () => {
  assert.equal(run(plan, "-r", "xx").status, 2);
  assert.match(run(plan, "-r", "xx").stderr, /choose one of nz, au, us, cn/);
  assert.equal(run().status, 2);
  assert.equal(run("missing.arch").status, 2);
  assert.match(run("--help").stdout, /Usage: archlang-mep/);
});
