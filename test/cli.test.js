import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    assert.match(r.stdout, /71 electrical, 23 plumbing/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("reads the job's settings and explains a mistake in them", () => {
  const out = mkdtempSync(join(tmpdir(), "archlang-mep-"));
  try {
    const good = join(out, "job.json");
    writeFileSync(good, JSON.stringify({ drainage: { connectionDepth: 1200 } }));
    const r = run(plan, "-s", good, "-o", out, "-f", "svg");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Settings: drainage\.connectionDepth 1200/);
    const bad = join(out, "bad.json");
    writeFileSync(bad, JSON.stringify({ drainage: { fall: 40 } }));
    assert.equal(run(plan, "-s", bad, "-o", out).status, 1);
    assert.match(run(plan, "-s", bad, "-o", out).stderr, /unknown setting drainage\.fall/);
    assert.equal(run(plan, "-s", join(out, "missing.json")).status, 2);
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

test("names the job from the plan's title, not from a comment", () => {
  const out = mkdtempSync(join(tmpdir(), "archlang-mep-"));
  try {
    const commented = join(out, "plan.arch");
    writeFileSync(commented, '# project "Not this"\n' + readFileSync(plan, "utf8"));
    const r = run(commented, "-o", out, "-f", "svg");
    assert.equal(r.status, 0, r.stderr);
    const json = JSON.parse(readFileSync(join(out, "takeoff.json"), "utf8"));
    assert.equal(json.project, "Family home, Auckland");
    assert.equal(json.settings.job, null);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test("says which file it could not write, without a stack trace", () => {
  const out = mkdtempSync(join(tmpdir(), "archlang-mep-"));
  try {
    const notADir = join(out, "taken");
    writeFileSync(notADir, "");
    const r = run(plan, "-o", notADir, "-f", "svg");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /^archlang-mep: cannot create .*taken: /);
    assert.doesNotMatch(r.stderr, /\n\s+at /);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
