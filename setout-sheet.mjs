// Setting-out sheets: the services sheets with every schedule row's number (E01, P01, ...)
// beside its symbol, placed clear of walls, symbols and text.
import { compile } from "@chanmeng666/archlang";
import { servicesPlugins, unit, idBox, COLORS } from "./services-plugin.mjs";
import { sheetSource } from "./sheet.mjs";

const plugins = servicesPlugins();
const r0 = (n) => Math.round(n);
const pt = (p) => "(" + r0(p.x) + "," + r0(p.y) + ")";

function textBox(prim) {
  const wide = [...String(prim.value)].reduce((s, ch) => s + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6), 0) * prim.size;
  const x0 = prim.anchor === "start" ? prim.at.x : prim.anchor === "end" ? prim.at.x - wide : prim.at.x - wide / 2;
  return { x0, y0: prim.at.y - prim.size * 0.6, x1: x0 + wide, y1: prim.at.y + prim.size * 0.6 };
}
const ptsBox = (pts) => ({ x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) });
function primBox(prim) {
  if (prim.t === "text") return textBox(prim);
  if (prim.t === "circle") return { x0: prim.center.x - prim.r, y0: prim.center.y - prim.r, x1: prim.center.x + prim.r, y1: prim.center.y + prim.r };
  if (prim.t === "polygon") return ptsBox(prim.pts);
  if (prim.t === "path") return ptsBox(prim.loops.flatMap((l) => [l.start, ...l.edges.map((e) => e.to)]));
  return null;
}
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
// Does segment p-q pass through box b?
function segHitsBox(p, q, b) {
  let t0 = 0;
  let t1 = 1;
  const d = { x: q.x - p.x, y: q.y - p.y };
  for (const [pn, qn] of [[-d.x, p.x - b.x0], [d.x, b.x1 - p.x], [-d.y, p.y - b.y0], [d.y, b.y1 - p.y]]) {
    if (Math.abs(pn) < 1e-9) {
      if (qn < 0) return false;
    } else {
      const t = qn / pn;
      if (pn < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
  }
  return t0 <= t1;
}
function segsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Statements that put each row's number beside its symbol on a sheet. */
export function idStatements(src, statements, number, rows, walls) {
  const base = compile(sheetSource(src, statements, number), { plugins, noCache: true });
  if (base.errors.length) throw new Error(number + ": " + JSON.stringify(base.errors).slice(0, 500));
  const sizes = base.scene.sizes;
  const u = unit(sizes);
  const hard = [];
  const soft = [];
  const lines = [];
  for (const n of base.scene.nodes) {
    const box = primBox(n.prim);
    if (n.layer === "annotations" || n.layer === "labels") {
      if (n.prim.t === "line") lines.push([n.prim.a, n.prim.b]);
      else if (box) hard.push(box);
    } else if (["furniture", "doors", "openings"].includes(n.layer) && box) soft.push(box);
  }
  // Wall bands, from the plan's wall centrelines and thicknesses.
  const wallSegs = [];
  for (const w of walls) {
    const p = w.points;
    const n = w.closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) wallSegs.push({ a: p[i], b: p[(i + 1) % p.length], t: w.thickness ?? 100 });
  }
  const wallBoxes = wallSegs.map((s) => {
    const h = s.t / 2 + 20;
    return { x0: Math.min(s.a.x, s.b.x) - h, y0: Math.min(s.a.y, s.b.y) - h, x1: Math.max(s.a.x, s.b.x) + h, y1: Math.max(s.a.y, s.b.y) + h };
  });

  // Crowded points first, while there is still room around them.
  const crowd = (r) => rows.filter((o) => Math.hypot(o.at.x - r.at.x, o.at.y - r.at.y) < u * 2.5).length;
  const order = [...rows].sort((a, b) => crowd(b) - crowd(a));
  const out = [];
  const leaders = [];
  for (const row of order) {
    const { w, h } = idBox(sizes, row.id);
    let best = null;
    for (const dist of [1.0, 1.35, 1.8, 2.4, 3.1, 4.0]) {
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const c = { x: row.at.x + Math.cos(a) * (dist * u + w / 2 * Math.abs(Math.cos(a))), y: row.at.y + Math.sin(a) * (dist * u + h / 2 * Math.abs(Math.sin(a))) };
        const box = { x0: c.x - w / 2 - 25, y0: c.y - h / 2 - 25, x1: c.x + w / 2 + 25, y1: c.y + h / 2 + 25 };
        let cost = dist * 40 + (k % 4 === 0 ? 0 : k % 2 === 0 ? 6 : 12);
        for (const b of hard) if (overlap(box, b) > 0) cost += 1000;
        for (const b of wallBoxes) if (overlap(box, b) > 0) cost += 800;
        for (const b of soft) if (overlap(box, b) > 0) cost += 30;
        for (const [p, q] of lines) if (segHitsBox(p, q, box)) cost += 120;
        for (const s of wallSegs) if (segsCross(row.at, c, s.a, s.b)) cost += 600;
        // A number must sit nearer its own point than any other, so a pair of hot and cold
        // points can never be read the wrong way round, and leaders should not cross.
        const own = Math.hypot(c.x - row.at.x, c.y - row.at.y);
        for (const o of rows) if (o !== row && Math.hypot(c.x - o.at.x, c.y - o.at.y) < own) cost += 300;
        for (const [p, q] of leaders) if (segsCross(row.at, c, p, q)) cost += 150;
        if (!best || cost < best.cost) best = { cost, c, box };
      }
      if (best.cost < 200) break;
    }
    hard.push(best.box);
    lines.push([row.at, best.c]);
    leaders.push([row.at, best.c]);
    out.push({ id: row.id, at: best.c, from: row.at, cost: best.cost });
  }
  const stmts = out.map((x) => "mepid at " + pt(x.at) + " from " + pt(x.from) + " color " + JSON.stringify(COLORS.ink) + " " + JSON.stringify(x.id));
  return { stmts, worst: out.filter((x) => x.cost >= 200).map((x) => x.id + ":" + Math.round(x.cost)) };
}
