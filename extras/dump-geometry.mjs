// Dump an ArchLang plan's resolved geometry as JSON for the IFC exporter.
//   node dump-geometry.mjs <plan.arch> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import { readPlan } from "../src/design.js";

const [planPath, outPath] = process.argv.slice(2);
const P = readPlan(readFileSync(planPath, "utf8"));
const EPS = 1;

// Half the thickness of the wall along each room edge, so a room can be inset to its
// inner faces.
function edgeHalf(fixed, lo, hi, horizontal) {
  let best = 0;
  for (const s of P.segs) {
    const h = Math.abs(s.a.y - s.b.y) < EPS;
    if (h !== horizontal) continue;
    if (horizontal ? Math.abs(s.a.y - fixed) > EPS : Math.abs(s.a.x - fixed) > EPS) continue;
    const a = horizontal ? Math.min(s.a.x, s.b.x) : Math.min(s.a.y, s.b.y);
    const b = horizontal ? Math.max(s.a.x, s.b.x) : Math.max(s.a.y, s.b.y);
    if (Math.min(b, hi) - Math.max(a, lo) > 1) best = Math.max(best, s.thickness / 2);
  }
  return best;
}

const rooms = P.rooms.map((r) => {
  const top = edgeHalf(r.y, r.x, r.x + r.w, true);
  const bottom = edgeHalf(r.y + r.h, r.x, r.x + r.w, true);
  const left = edgeHalf(r.x, r.y, r.y + r.h, false);
  const right = edgeHalf(r.x + r.w, r.y, r.y + r.h, false);
  return {
    id: r.id,
    label: r.label,
    uses: r.uses,
    cls: r.cls,
    rect: { x: r.x, y: r.y, w: r.w, h: r.h },
    inner: { x: r.x + left, y: r.y + top, w: r.w - left - right, h: r.h - top - bottom },
  };
});

const walls = P.ir.walls.map((w) => ({
  id: w.id,
  category: w.category,
  thickness: w.thickness,
  height: w.height ?? 3000,
  closed: !!w.closed,
  points: w.points,
  openings: (w.openings ?? []).map((o) => ({ owner: o.ownerId, kind: o.kind, at: o.at, width: o.width, sill: o.sill ?? 0, head: o.head ?? w.height ?? 3000 })),
}));

const byId = new Map(P.ir.elements.map((e) => [e.id, e]));
const doors = P.doors.map((d) => ({ id: d.id, kind: d.doorKind ?? "hinged", at: d.at, width: d.width, head: d.head ?? 2100 }));
const windows = P.windows.map((w) => ({ id: w.id, at: w.at, width: w.width, sill: w.sill ?? 900, head: w.head ?? 2100 }));
const furniture = P.furniture.map((f) => ({ id: f.id, category: f.category, room: f.room, x: f.x, y: f.y, w: f.w, h: f.h, rotate: byId.get(f.id)?.rotate ?? 0 }));
const name = P.ir.name ?? "Plan";
const project = P.ir.title?.project ?? name;

writeFileSync(outPath, JSON.stringify({ name, project, storeyHeight: P.ir.storeyHeight ?? 3000, rooms, walls, doors, windows, furniture }, null, 1));
console.log(JSON.stringify({ rooms: rooms.length, walls: walls.length, openings: walls.reduce((n, w) => n + w.openings.length, 0), doors: doors.length, windows: windows.length, furniture: furniture.length, project }));

