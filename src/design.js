// Preliminary services design for an ArchLang plan. It reads the resolved plan (rooms,
// walls, doors, fixtures) and writes plugin statements for two sheets: electrical and
// plumbing/drainage. What goes where, and the words on the sheets, come from a rule pack
// (rules.mjs): New Zealand, Australia, United States or China.
//
// This is a first pass for discussion with the trades. It does not size cables. Where the
// pack has hot water and drainage rules (New Zealand: NZBC G12/AS1 and G13/AS1-AS2) it
// sizes pipes and drains, sets falls and vents and places a tempering valve from their
// tables; it applies no standard in full.
import { resolvePlan, doorSwing } from "@chanmeng666/archlang";
import { SYMBOLS, LINES, servicesPlugins } from "./elements.js";
import { RULE_PACKS } from "./rules.js";

const EPS = 1;
// A plan reads with the services elements, so it can fix where some of them go.
const PLAN_PLUGINS = servicesPlugins();
// The symbols a plan may place itself: the design keeps them where the plan puts them.
export const PIN_KINDS = ["hwc", "toby", "sewer", "gully", "org"];
const r0 = (n) => Math.round(n);
const pt = (p) => "(" + r0(p.x) + "," + r0(p.y) + ")";
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const polyLen = (pts) => pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0);

/** The point a distance d along a polyline, or its far end. */
function pointAlong(pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1], pts[i]);
    if (seg > 0 && d <= seg) return add(pts[i - 1], { x: (pts[i].x - pts[i - 1].x) / seg, y: (pts[i].y - pts[i - 1].y) / seg }, d);
    d -= seg;
  }
  return pts[pts.length - 1];
}

function has(r, ...uses) {
  return r.uses.some((u) => uses.includes(u));
}
function roomClass(r) {
  if (has(r, "bath", "wc", "ensuite")) return "bath";
  if (has(r, "kitchen")) return "kitchen";
  if (has(r, "bedroom")) return "bedroom";
  if (has(r, "living", "dining", "lounge", "family")) return "living";
  if (has(r, "entry")) return "entry";
  if (has(r, "hall", "circulation")) return "hall";
  if (has(r, "utility", "laundry")) return "laundry";
  if (has(r, "garage")) return "garage";
  if (has(r, "office")) return "office";
  if (has(r, "storage")) return "storage";
  return "other";
}

function edgesOf(r) {
  const x0 = r.x, y0 = r.y, x1 = r.x + r.w, y1 = r.y + r.h;
  return [
    { room: r, name: "top", axis: "h", fixed: y0, lo: x0, hi: x1, inward: { x: 0, y: 1 }, rot: 0 },
    { room: r, name: "bottom", axis: "h", fixed: y1, lo: x0, hi: x1, inward: { x: 0, y: -1 }, rot: 180 },
    { room: r, name: "left", axis: "v", fixed: x0, lo: y0, hi: y1, inward: { x: 1, y: 0 }, rot: -90 },
    { room: r, name: "right", axis: "v", fixed: x1, lo: y0, hi: y1, inward: { x: -1, y: 0 }, rot: 90 },
  ];
}
const along = (e, p) => (e.axis === "h" ? p.x : p.y);
const onEdge = (e, t) => (e.axis === "h" ? { x: t, y: e.fixed } : { x: e.fixed, y: t });

function subtract(intervals, lo, hi) {
  const out = [];
  for (const [a, b] of intervals) {
    if (hi <= a || lo >= b) out.push([a, b]);
    else {
      if (lo > a) out.push([a, lo]);
      if (hi < b) out.push([hi, b]);
    }
  }
  return out.filter(([a, b]) => b - a > 1);
}

export function readPlan(src) {
  const { ir, diagnostics } = resolvePlan(src, { plugins: PLAN_PLUGINS });
  const errors = diagnostics.filter((d) => d.severity === "error");
  if (!ir || errors.length) throw new Error("The plan does not compile: " + errors.map((e) => e.message).join("; "));
  const els = ir.elements;
  const rooms = els
    .filter((e) => e.kind === "room" && e.at && e.size)
    .map((e) => ({ id: e.id, label: e.label ?? e.id, uses: e.uses ?? [], x: e.at.x, y: e.at.y, w: e.size.w, h: e.size.h }));
  for (const r of rooms) r.cls = roomClass(r);
  const segs = [];
  for (const w of ir.walls) {
    const p = w.points;
    const n = w.closed ? p.length : p.length - 1;
    for (let i = 0; i < n; i++) segs.push({ a: p[i], b: p[(i + 1) % p.length], thickness: w.thickness, category: w.category, wallId: w.id });
  }
  const hosted = (k) => els.filter((e) => e.kind === k && e.host);
  const furniture = els
    .filter((e) => e.kind === "furniture" && e.at && e.size)
    .map((e) => ({ id: e.id, category: e.category, room: e.room, x: e.at.x, y: e.at.y, w: e.size.w, h: e.size.h }));
  const outdoor = els.filter((e) => e.kind === "outdoor");
  // Services the plan places itself (see PIN_KINDS); any other services element is a mistake.
  const placed = els.filter((e) => ["mep", "mepline", "mepnote", "mepid"].includes(e.kind));
  const stray = placed.find((e) => e.kind !== "mep" || !PIN_KINDS.includes(e.symbol));
  if (stray) throw new Error("A plan can place only " + PIN_KINDS.map((k) => "mep " + k).join(", ") + "; it has " + (stray.kind === "mep" ? "mep " + stray.symbol : stray.kind) + ".");
  const pins = placed.map((e) => ({ kind: e.symbol, at: e.at, span: e.span }));
  for (const k of ["hwc", "toby", "sewer", "org"]) {
    if (pins.filter((p) => p.kind === k).length > 1) throw new Error("A plan can place one mep " + k + "; it has " + pins.filter((p) => p.kind === k).length + ".");
  }
  return { ir, rooms, segs, doors: hosted("door"), openings: hosted("opening"), windows: hosted("window"), furniture, outdoor, site: ir.site, pins };
}

export function designServices(src, pack = RULE_PACKS.nz) {
  const PW = pack.power;
  const T = pack.tags;
  const P = readPlan(src);
  const pinOf = (kind) => P.pins.find((x) => x.kind === kind)?.at ?? null;
  // Things the design changed or could not do as asked, for the report.
  const warnings = [];
  const { rooms, segs, doors, openings, windows, furniture } = P;
  const inRoom = (p) => rooms.find((r) => p.x > r.x + EPS && p.x < r.x + r.w - EPS && p.y > r.y + EPS && p.y < r.y + r.h - EPS);
  const bbox = {
    x0: Math.min(...rooms.map((r) => r.x)),
    y0: Math.min(...rooms.map((r) => r.y)),
    x1: Math.max(...rooms.map((r) => r.x + r.w)),
    y1: Math.max(...rooms.map((r) => r.y + r.h)),
  };
  const extT = Math.max(...segs.filter((s) => s.category === "exterior").map((s) => s.thickness), 200);
  const outer = { x0: bbox.x0 - extT / 2, y0: bbox.y0 - extT / 2, x1: bbox.x1 + extT / 2, y1: bbox.y1 + extT / 2 };

  function edgeWall(e) {
    const mid = (e.lo + e.hi) / 2;
    let best = null;
    for (const s of segs) {
      const horiz = Math.abs(s.a.y - s.b.y) < EPS;
      if ((e.axis === "h") !== horiz) continue;
      if (e.axis === "h" && Math.abs(s.a.y - e.fixed) > EPS) continue;
      if (e.axis === "v" && Math.abs(s.a.x - e.fixed) > EPS) continue;
      const lo = Math.min(along(e, s.a), along(e, s.b));
      const hi = Math.max(along(e, s.a), along(e, s.b));
      if (hi - lo < 1) continue;
      const overlap = Math.min(hi, e.hi) - Math.max(lo, e.lo);
      if (overlap > 1 && (!best || overlap > best.overlap)) best = { ...s, overlap, covers: lo <= mid && mid <= hi };
    }
    return best;
  }
  for (const r of rooms) {
    r.edges = edgesOf(r);
    for (const e of r.edges) {
      const w = edgeWall(e);
      e.thick = w ? w.thickness : 0;
      e.exterior = !!w && w.category === "exterior";
      e.walled = !!w;
    }
  }

  // Doors, openings and windows that sit on a room edge.
  function hostedOn(e, item) {
    const h = item.host;
    if (e.axis === "h") {
      if (Math.abs(h.a.y - e.fixed) > EPS || Math.abs(h.b.y - e.fixed) > EPS) return null;
    } else if (Math.abs(h.a.x - e.fixed) > EPS || Math.abs(h.b.x - e.fixed) > EPS) return null;
    const c = along(e, item.at);
    if (c < e.lo - EPS || c > e.hi + EPS) return null;
    return { c, w: item.width };
  }
  for (const r of rooms) {
    for (const e of r.edges) {
      e.doors = doors.map((d) => ({ d, h: hostedOn(e, d) })).filter((x) => x.h);
      e.openings = openings.map((o) => ({ o, h: hostedOn(e, o) })).filter((x) => x.h);
      e.windows = windows.map((w) => ({ w, h: hostedOn(e, w) })).filter((x) => x.h);
    }
  }

  // Which rooms each door or opening joins, and where its latch side is.
  function sidesOf(item) {
    const h = item.host;
    const len = Math.hypot(h.b.x - h.a.x, h.b.y - h.a.y);
    const u = { x: (h.b.x - h.a.x) / len, y: (h.b.y - h.a.y) / len };
    const n = { x: -u.y, y: u.x };
    const off = h.thickness / 2 + 150;
    const plus = inRoom(add(item.at, n, off));
    const minus = inRoom(add(item.at, n, -off));
    return { u, n, plus, minus };
  }
  const entrances = [];
  for (const d of doors) {
    const s = sidesOf(d);
    const sw = d.doorKind && d.doorKind !== "hinged" && d.doorKind !== "double" ? null : doorSwing(d);
    entrances.push({ item: d, type: "door", ...s, latch: sw ? sw.farJamb : null, swingSide: sw ? Math.sign((sw.leafEnd.x - d.at.x) * s.n.x + (sw.leafEnd.y - d.at.y) * s.n.y) : 0 });
  }
  for (const o of openings) entrances.push({ item: o, type: "opening", ...sidesOf(o), latch: null, swingSide: 0 });
  for (const en of entrances) {
    en.rooms = [en.plus, en.minus];
    en.exterior = !en.plus || !en.minus;
  }
  const entrancesOf = (r) => entrances.filter((en) => en.plus === r || en.minus === r);
  const otherSide = (en, r) => (en.plus === r ? en.minus : en.plus);

  const furnIn = (r) => furniture.filter((f) => f.room === r.id || inRoom({ x: f.x + f.w / 2, y: f.y + f.h / 2 }) === r);
  const fpEdgeTouch = (f, e) => {
    const face = e.fixed + (e.axis === "h" ? e.inward.y : e.inward.x) * (e.thick / 2);
    if (e.axis === "h") {
      const near = e.inward.y > 0 ? f.y : f.y + f.h;
      return Math.abs(near - face) < 200 ? [f.x, f.x + f.w] : null;
    }
    const near = e.inward.x > 0 ? f.x : f.x + f.w;
    return Math.abs(near - face) < 200 ? [f.y, f.y + f.h] : null;
  };

  const BLOCKING = new Set(["wardrobe", "bookshelf", "fridge", "shower", "bathtub", "wc", "basin", "vanity", "washer", "dryer", "pantry", "display_cabinet", "upper_cabinet"]);
  // Wall space already taken by a symbol, per room edge, so later symbols keep clear of it.
  const occ = new Map();
  const occKey = (e) => e.room.id + ":" + e.name;
  const occupy = (e, t, half) => {
    if (!occ.has(occKey(e))) occ.set(occKey(e), []);
    occ.get(occKey(e)).push([t - half, t + half]);
  };
  function freeIntervals(e, { avoidWindows = true, margin = 300 } = {}) {
    if (!e.walled) return [];
    let iv = [[e.lo + margin, e.hi - margin]];
    for (const { h } of [...e.doors, ...e.openings]) iv = subtract(iv, h.c - h.w / 2 - 250, h.c + h.w / 2 + 250);
    if (avoidWindows) for (const { h } of e.windows) iv = subtract(iv, h.c - h.w / 2 - 100, h.c + h.w / 2 + 100);
    for (const [a, b] of occ.get(occKey(e)) ?? []) iv = subtract(iv, a, b);
    for (const f of furnIn(e.room)) {
      if (!BLOCKING.has(f.category)) continue;
      const span = fpEdgeTouch(f, e);
      if (span) iv = subtract(iv, span[0] - 50, span[1] + 50);
    }
    return iv;
  }
  const wallPoint = (e, t, depth = 150) => add(onEdge(e, t), e.inward, e.thick / 2 + depth);
  const outsidePoint = (e, t, depth = 250) => add(onEdge(e, t), e.inward, -(e.thick / 2 + depth));

  const E = []; // electrical statements
  const Pl = []; // plumbing statements
  const used = { e: new Set(), p: new Set(), el: new Set(), pl: new Set() };
  const circuits = new Map();
  // Every symbol and run is also kept as data, for the setting-out schedule and the
  // material take-off (takeoff.mjs).
  const points = [];
  const runs = [];
  let lastSym = null;
  // Circuits are recorded by role (lp, lq, pk, ...) and named by the pack.
  const addCircuit = (role, what, room) => {
    const name = pack.circuits.map[role];
    if (!name) return;
    // A circuit recorded right after a symbol is that symbol's circuit.
    if (lastSym && !lastSym.circuit && lastSym.trade === "electrical") lastSym.circuit = name;
    if (!circuits.has(name)) circuits.set(name, { name, what, rooms: new Map(), count: 0 });
    const c = circuits.get(name);
    c.count++;
    if (room) c.rooms.set(room.label, (c.rooms.get(room.label) ?? 0) + 1);
  };
  const sym = (list, set, kind, p, rot = 0, tag, meta = {}) => {
    set.add(kind);
    const glyph = pack.glyphs?.[kind];
    list.push("mep " + kind + " at " + pt(p) + (rot ? " rot " + r0(rot) : "") + (tag ? " tag " + JSON.stringify(tag) : "") + (glyph ? " label " + JSON.stringify(glyph) : ""));
    lastSym = { trade: list === E ? "electrical" : "plumbing", kind, p: { x: p.x, y: p.y }, rot: rot ?? 0, tag: tag ?? null, circuit: null, ...meta };
    points.push(lastSym);
  };
  const line = (list, set, kind, pts, label, meta = {}) => {
    const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 1);
    if (clean.length < 2) return;
    set.add(kind);
    list.push("mepline " + kind + (label ? " label " + JSON.stringify(label) : "") + " { " + clean.map(pt).join(" ") + " }");
    runs.push({ trade: list === E ? "electrical" : "plumbing", kind, pts: clean.map((p) => ({ x: p.x, y: p.y })), ...meta });
  };
  const esym = (kind, p, rot, tag, meta) => sym(E, used.e, kind, p, rot, tag, meta);
  const psym = (kind, p, rot, tag, meta) => sym(Pl, used.p, kind, p, rot, tag, meta);
  const eline = (kind, pts, label, meta) => line(E, used.el, kind, pts, label, meta);
  const pline = (kind, pts, label, meta) => line(Pl, used.pl, kind, pts, label, meta);

  // ---------------------------------------------------------------- lights
  const lights = new Map();
  for (const r of rooms) {
    const list = [];
    const big = Math.max(r.w, r.h);
    const horiz = r.w >= r.h;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (r.cls === "hall" || r.cls === "entry") {
      const n = Math.max(1, Math.round(big / (r.cls === "hall" ? 3000 : 2400)));
      for (let i = 0; i < n; i++) {
        const t = (horiz ? r.x : r.y) + ((i + 0.5) * big) / n;
        list.push({ kind: "downlight", p: horiz ? { x: t, y: cy } : { x: cx, y: t } });
      }
    } else if (r.cls === "living" || r.cls === "kitchen" || (r.w * r.h) / 1e6 > 16) {
      const nx = Math.max(2, Math.round(r.w / 2000));
      const ny = Math.max(r.h > 2800 ? 2 : 1, Math.round(r.h / 2000));
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) list.push({ kind: "downlight", p: { x: r.x + ((i + 0.5) * r.w) / nx, y: r.y + ((j + 0.5) * r.h) / ny } });
    } else {
      list.push({ kind: "light", p: { x: cx, y: cy } });
    }
    lights.set(r, list);
  }

  // Bathroom fan over the bath or shower, moving the light off it if they crowd.
  for (const r of rooms.filter((x) => x.cls === "bath")) {
    const wet = furnIn(r).find((f) => f.category === "shower" || f.category === "bathtub");
    const fanAt = wet ? { x: wet.x + wet.w / 2, y: wet.y + wet.h / 2 } : { x: r.x + r.w * 0.75, y: r.y + r.h * 0.25 };
    const list = lights.get(r);
    for (const l of list) {
      if (dist(l.p, fanAt) < 900) l.p = { x: r.x + r.w / 2, y: fanAt.y < r.y + r.h / 2 ? r.y + r.h * 0.7 : r.y + r.h * 0.3 };
    }
    r.fan = fanAt;
  }

  // ---------------------------------------------------------------- switches
  function edgeFor(r, en) {
    for (const e of r.edges) if (hostedOn(e, en.item)) return e;
    return null;
  }
  // Put a switch beside a door or opening, on the latch side, wrapping round a corner if the
  // opening runs right up to it.
  // Is this stretch of a room's wall clear of openings, tall furniture and other symbols?
  function wallSpotFree(e, t, half) {
    if (!e.walled || t - half < e.lo + 100 || t + half > e.hi - 100) return false;
    const hit = (a, b) => b > t - half && a < t + half;
    if ([...e.doors, ...e.openings].some(({ h }) => hit(h.c - h.w / 2, h.c + h.w / 2))) return false;
    if ((occ.get(occKey(e)) ?? []).some(([a, b]) => hit(a, b))) return false;
    return !furnIn(e.room).some((f) => {
      if (!BLOCKING.has(f.category)) return false;
      const span = fpEdgeTouch(f, e);
      return span && hit(span[0], span[1]);
    });
  }
  // A switch beside a door or opening, on the latch side when there is one. If the opening
  // runs right up to a corner it goes round onto the neighbouring wall; a spot behind a
  // fridge or wardrobe is skipped in favour of the other jamb.
  function switchBeside(r, en, extra = 0) {
    const e = edgeFor(r, en);
    if (!e) return null;
    const h = hostedOn(e, en.item);
    let jambs = [h.c - h.w / 2, h.c + h.w / 2];
    if (en.latch) {
      const lt = along(e, en.latch);
      if (Math.abs(lt - jambs[1]) < Math.abs(lt - jambs[0])) jambs.reverse();
    } else {
      jambs.sort((a, b) => Math.min(b - e.lo, e.hi - b) - Math.min(a - e.lo, e.hi - a));
    }
    const cands = [];
    for (const jamb of jambs) {
      const dir = jamb < h.c ? -1 : 1;
      const t = jamb + dir * (200 + extra);
      if (t > e.lo + 150 && t < e.hi - 150) {
        cands.push({ p: wallPoint(e, t, 120), rot: e.rot, e, t });
        continue;
      }
      const corner = onEdge(e, dir < 0 ? e.lo : e.hi);
      const next = r.edges.find((x) => x.axis !== e.axis && Math.abs(x.fixed - (x.axis === "h" ? corner.y : corner.x)) < EPS);
      if (!next || !next.walled) continue;
      const start = along(next, corner);
      const t2 = start + (start <= next.lo + EPS ? 1 : -1) * (300 + e.thick / 2 + extra);
      cands.push({ p: wallPoint(next, t2, 120), rot: next.rot, e: next, t: t2 });
    }
    return cands.find((c) => wallSpotFree(c.e, c.t, 120)) ?? cands[0] ?? null;
  }

  const publicRank = { entry: 0, hall: 1, living: 2, kitchen: 3 };
  const lightingCircuit = (r) => (["bedroom", "bath", "hall", "office"].includes(r.cls) ? "lq" : "lp");
  const switchPos = new Map();
  for (const r of rooms) {
    const ens = entrancesOf(r);
    const interior = ens.filter((en) => !en.exterior);
    const exterior = ens.filter((en) => en.exterior);
    let primary = null;
    if (r.cls === "entry" && exterior.length) primary = exterior[0];
    else
      primary = [...interior].sort((a, b) => (publicRank[otherSide(a, r)?.cls] ?? 9) - (publicRank[otherSide(b, r)?.cls] ?? 9))[0] ?? exterior[0] ?? null;
    if (!primary) continue;
    const s1 = switchBeside(r, primary);
    if (!s1) continue;
    const switches = [s1];
    let candidates = ens.filter((en) => en !== primary && !(en.exterior && r.cls !== "entry"));
    // A hall's second switch belongs at the bedroom end, where people come out at night.
    if (r.cls === "hall") {
      const privateEnd = candidates.filter((en) => ["bedroom", "bath"].includes(otherSide(en, r)?.cls));
      if (privateEnd.length) candidates = privateEnd;
    }
    if (["hall", "living", "kitchen"].includes(r.cls) && candidates.length) {
      let far = null;
      for (const en of candidates) {
        const s = switchBeside(r, en);
        if (s && dist(s.p, s1.p) > 4000 && (!far || dist(s.p, s1.p) > dist(far.p, s1.p))) far = s;
      }
      if (far) switches.push(far);
    }
    const kind = switches.length > 1 ? "switch2" : "switch";
    for (const s of switches) {
      esym(kind, s.p, s.rot);
      occupy(s.e, s.t, 300);
    }
    switchPos.set(r, switches);
    // Link: each switch to the nearest light, then light to light.
    const ls = lights.get(r).map((l) => l.p);
    if (ls.length) {
      for (const s of switches) {
        const near = ls.reduce((a, b) => (dist(a, s.p) <= dist(b, s.p) ? a : b));
        eline("switching", [s.p, near]);
      }
      const done = [ls[0]];
      const left = ls.slice(1);
      while (left.length) {
        let bi = 0, bj = 0, bd = Infinity;
        left.forEach((p, i) => done.forEach((q, j) => {
          const d = dist(p, q);
          if (d < bd) { bd = d; bi = i; bj = j; }
        }));
        eline("switching", [done[bj], left[bi]]);
        done.push(left.splice(bi, 1)[0]);
      }
    }
    for (const l of lights.get(r)) {
      esym(l.kind, l.p);
      addCircuit(lightingCircuit(r), "Lighting", r);
    }
    if (r.fan) {
      esym("fan", r.fan);
      eline("switching", [ls.length ? ls.reduce((a, b) => (dist(a, r.fan) <= dist(b, r.fan) ? a : b)) : s1.p, r.fan]);
      addCircuit("lq", "Lighting", r);
    }
    // Exterior doors: a wall light outside and its own switch inside.
    for (const en of exterior) {
      const e = edgeFor(r, en);
      if (!e) continue;
      const h = hostedOn(e, en.item);
      const side = h.c + h.w / 2 + 350 < e.hi ? 1 : -1;
      const lp = outsidePoint(e, h.c + side * (h.w / 2 + 350), 120);
      esym("extlight", lp, e.rot + 180);
      addCircuit("lp", "Lighting", r);
      if (PW.outdoor) {
        const op = outsidePoint(e, h.c - side * (h.w / 2 + 450), 110);
        esym("outlet", op, e.rot + 180, T.outdoor);
        addCircuit("ex", "Power", r);
      }
      const s = switchBeside(r, en, en === primary ? 320 : 0);
      if (s) {
        esym("switch", s.p, s.rot, T.ext);
        occupy(s.e, s.t, 300);
        eline("switching", [s.p, lp]);
      }
    }
  }

  // ---------------------------------------------------------------- power
  const powerCircuit = (r) => (r.cls === "kitchen" ? "pk" : ["bedroom", "office"].includes(r.cls) ? "pb" : r.cls === "laundry" || r.cls === "garage" ? "pl" : r.cls === "bath" ? "pw" : "pg");
  const outletsByRoom = new Map();
  const placeOutlet = (r, e, t, kind = "outlet", tag, circuit) => {
    const p = wallPoint(e, t, 110);
    esym(kind, p, e.rot, tag);
    occupy(e, t, 280);
    if (!outletsByRoom.has(r)) outletsByRoom.set(r, []);
    outletsByRoom.get(r).push(p);
    addCircuit(circuit ?? powerCircuit(r), kind === "outlet" ? "Power" : "Dedicated", r);
    return p;
  };
  function spread(r, n, avoid = []) {
    const cands = [];
    for (const pass of [true, false]) {
      for (const e of r.edges) {
        for (const [a, b] of freeIntervals(e, { avoidWindows: pass })) {
          for (let t = a; t <= b; t += 200) cands.push({ e, t, p: wallPoint(e, t, 110), pen: pass ? 1 : 0.65 });
        }
      }
      if (cands.length >= n * 3) break;
    }
    const taken = [...avoid, ...(outletsByRoom.get(r) ?? [])];
    const picks = [];
    for (let k = 0; k < n && cands.length; k++) {
      let best = null, bestScore = -1;
      for (const c of cands) {
        const d = taken.length ? Math.min(...taken.map((q) => dist(q, c.p))) : dist(c.p, { x: r.x, y: r.y });
        const score = d * c.pen;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (!best || (taken.length && bestScore < 900)) break;
      picks.push(best);
      taken.push(best.p);
    }
    return picks;
  }

  // Living room first: the TV wall faces the sofa, then the heat pump takes the best
  // clear stretch of wall that is left, preferring an outside wall.
  const living = rooms.filter((r) => r.cls === "living").sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (living) {
    const sofa = furnIn(living).find((f) => f.category === "sofa" || f.category === "sofa_l");
    const touch = sofa && living.edges.find((e) => fpEdgeTouch(sofa, e));
    const opp = touch && living.edges.find((e) => e.axis === touch.axis && e !== touch);
    if (opp && PW.tvPoint) {
      const t0 = touch.axis === "h" ? sofa.x + sofa.w / 2 : sofa.y + sofa.h / 2;
      const best = freeIntervals(opp).map(([a, b]) => clamp(t0, a, b)).sort((a, b) => Math.abs(a - t0) - Math.abs(b - t0))[0];
      if (best !== undefined) {
        esym("data", wallPoint(opp, best, 110), opp.rot, T.tv);
        occupy(opp, best, 300);
        placeOutlet(living, opp, best + 500);
      }
    }
    let hp = null;
    for (const e of pack.heatPump ? living.edges : []) {
      for (const [a, b] of freeIntervals(e)) {
        const score = b - a + (e.exterior ? 2000 : 0);
        if (b - a >= 1400 && (!hp || score > hp.score)) hp = { e, t: (a + b) / 2, score };
      }
    }
    if (hp) {
      occupy(hp.e, hp.t, 900);
      const ip = wallPoint(hp.e, hp.t, 260);
      esym("heatpump", ip, hp.e.rot);
      const faces = [
        { d: ip.y - outer.y0, p: { x: ip.x, y: outer.y0 - 450 } },
        { d: outer.y1 - ip.y, p: { x: ip.x, y: outer.y1 + 450 } },
        { d: ip.x - outer.x0, p: { x: outer.x0 - 450, y: ip.y } },
        { d: outer.x1 - ip.x, p: { x: outer.x1 + 450, y: ip.y } },
      ].sort((a, b) => a.d - b.d);
      const op = faces[0].p;
      const vertical = Math.abs(op.x - ip.x) < 1;
      esym("heatpump_out", op, vertical ? 0 : 90);
      eline("refrig", [ip, op]);
      esym("dedicated", vertical ? { x: op.x + 1000, y: op.y } : { x: op.x, y: op.y + 1000 }, vertical ? 0 : 90, T.heatPump);
      addCircuit("hp", "Heat pump", living);
    }
  }

  // Wall length with nothing in the way, for codes that space outlets along the wall.
  const freeWallLength = (r) => r.edges.reduce((s, e) => s + freeIntervals(e, { avoidWindows: false }).reduce((q, [a, b]) => q + b - a, 0), 0);
  const bySpacing = (r, n) => (PW.wallSpacing ? Math.max(n, Math.ceil(freeWallLength(r) / PW.wallSpacing)) : n);
  const centre = (f) => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 });
  const onWallOf = (r, f) => {
    const e = r.edges.find((x) => fpEdgeTouch(f, x));
    if (!e) return null;
    const s = fpEdgeTouch(f, e);
    return { e, t: (s[0] + s[1]) / 2 };
  };

  for (const r of rooms) {
    const fs = furnIn(r);
    const entryPts = (switchPos.get(r) ?? []).map((s) => s.p);
    const have = () => outletsByRoom.get(r)?.length ?? 0;
    const fill = (n, tag) => {
      for (const c of spread(r, Math.max(0, n), entryPts)) placeOutlet(r, c.e, c.t, "outlet", tag);
    };
    if (r.cls === "bedroom") {
      const bed = fs.find((f) => ["bed", "double_bed", "bunk_bed"].includes(f.category));
      if (bed && PW.bedside) {
        let head = null;
        for (const e of r.edges) {
          const span = fpEdgeTouch(bed, e);
          if (!span) continue;
          const len = span[1] - span[0];
          if (!head || len < head.len) head = { e, span, len };
        }
        if (head) {
          for (const t of [head.span[0] - 300, head.span[1] + 300]) {
            if (t > head.e.lo + 200 && t < head.e.hi - 200) placeOutlet(r, head.e, t);
          }
        }
      }
      const want = bySpacing(r, have() + PW.bedroomExtra((r.w * r.h) / 1e6));
      fill(want - have());
    } else if (r.cls === "living") {
      const sofa = fs.find((f) => f.category === "sofa" || f.category === "sofa_l");
      const touch = sofa && r.edges.find((e) => fpEdgeTouch(sofa, e));
      if (touch) {
        for (const t of [touch.axis === "h" ? sofa.x - 300 : sofa.y - 300, touch.axis === "h" ? sofa.x + sofa.w + 300 : sofa.y + sofa.h + 300]) {
          if (t > touch.lo + 300 && t < touch.hi - 300) { placeOutlet(r, touch, t); break; }
        }
      }
      fill(bySpacing(r, PW.livingTotal(freeWallLength(r))) - have());
    } else if (r.cls === "kitchen") {
      const KB = PW.kitchenBench;
      const bench = fs.filter((f) => ["counter", "kitchen_sink", "stove", "dishwasher", "bar_counter"].includes(f.category));
      let benchPlaced = 0;
      for (const e of r.edges) {
        const items = bench.map((f) => ({ f, span: fpEdgeTouch(f, e) })).filter((x) => x.span);
        if (!items.length) continue;
        const lo = Math.min(...items.map((x) => x.span[0]));
        const hi = Math.max(...items.map((x) => x.span[1]));
        // Appliances first, so the bench outlets fill the wall that is left.
        for (const x of items) {
          const mid = (x.span[0] + x.span[1]) / 2;
          if (x.f.category === "stove") {
            if (PW.oven) {
              const half = (x.span[1] - x.span[0]) / 2;
              const t = [mid + half + 250, mid - half - 250].find((c) => wallSpotFree(e, c, 150)) ?? mid;
              placeOutlet(r, e, t, "dedicated", T.oven, "ov");
            }
            if (PW.rangehood === "fan") {
              esym("fan", wallPoint(e, mid, 420), 0, T.rangehood);
              addCircuit("lp", "Lighting", r);
            } else if (PW.rangehood === "socket") {
              placeOutlet(r, e, mid, "dedicated", T.rangehood, "pk");
            }
          }
          if (x.f.category === "dishwasher" && PW.dishwasher) placeOutlet(r, e, mid, "dedicated", T.dishwasher, "pk");
        }
        let iv = [[lo + 150, hi - 150]];
        for (const x of items) if (x.f.category === "stove" || x.f.category === "kitchen_sink") iv = subtract(iv, x.span[0] - 150, x.span[1] + 150);
        for (const { h } of e.windows) iv = subtract(iv, h.c - h.w / 2, h.c + h.w / 2);
        for (const [a, b] of occ.get(occKey(e)) ?? []) iv = subtract(iv, a, b);
        const n = Math.min(Math.max(1, Math.ceil((hi - lo) / KB.spacing)), KB.max - benchPlaced);
        let here = 0;
        for (const [a, b] of iv) {
          const k = Math.max(0, Math.min(n - here, Math.floor((b - a) / 600) + 1));
          for (let i = 0; i < k; i++) placeOutlet(r, e, a + ((i + 0.5) * (b - a)) / k, "outlet", KB.tag);
          here += k;
        }
        benchPlaced += here;
      }
      if (benchPlaced < KB.min) fill(KB.min - benchPlaced, KB.tag);
      const fridge = fs.find((f) => f.category === "fridge");
      const spot = fridge && PW.fridge && onWallOf(r, fridge);
      if (spot) placeOutlet(r, spot.e, spot.t, "dedicated", T.fridge, "pk");
    } else if (r.cls === "bath") {
      const B = PW.bath;
      const wet = fs.filter((f) => ["shower", "bathtub", "basin", "vanity"].includes(f.category));
      const target = wet.find((f) => f.category === "shower" || f.category === "bathtub");
      const basin = wet.find((f) => f.category === "basin" || f.category === "vanity");
      const cands = spread(r, 8, entryPts);
      const clear = cands.filter((c) => wet.every((f) => dist(c.p, centre(f)) > 700));
      if (B.towelRail && target) {
        const pick = (clear.length ? clear : cands).sort((a, b) => dist(a.p, centre(target)) - dist(b.p, centre(target)))[0];
        if (pick) placeOutlet(r, pick.e, pick.t, "dedicated", T.towelRail, "pw");
      }
      if (B.outlets) {
        const near = basin && B.nearBasin ? (c) => dist(c.p, centre(basin)) : (c) => -Math.min(...wet.map((f) => dist(c.p, centre(f))), 0);
        const free = cands.filter((c) => !target || dist(c.p, centre(target)) > 900);
        for (const c of (free.length ? free : cands).sort((a, b) => near(a) - near(b)).slice(0, B.outlets)) placeOutlet(r, c.e, c.t, "outlet", B.outletTag, "pw");
      }
    } else if (r.cls === "laundry") {
      const wm = fs.find((f) => f.category === "washer");
      const spot = wm && PW.laundry.washer && onWallOf(r, wm);
      if (spot) placeOutlet(r, spot.e, spot.t, "dedicated", T.washer);
      fill(PW.laundry.general);
    } else if (r.cls === "hall") {
      fill(bySpacing(r, PW.hall(Math.max(r.w, r.h))));
    } else if (r.cls === "entry") {
      fill(PW.entry);
    } else if (r.cls === "office" || r.cls === "garage" || r.cls === "other") {
      fill(bySpacing(r, PW[r.cls]));
    }
  }

  // Air conditioning: one dedicated socket high on a wall in each bedroom and the living
  // room, on an outside wall where there is room, for the indoor unit.
  if (PW.airCon) {
    for (const r of rooms.filter((x) => x.cls === "bedroom" || x.cls === "living")) {
      let pick = null;
      for (const e of [...r.edges.filter((x) => x.exterior), ...r.edges.filter((x) => !x.exterior)]) {
        const iv = freeIntervals(e).find(([a, b]) => b - a >= 500);
        if (iv) {
          pick = { e, t: (iv[0] + iv[1]) / 2 };
          break;
        }
      }
      if (pick) placeOutlet(r, pick.e, pick.t, "dedicated", T.airCon, "ac");
    }
  }

  // ---------------------------------------------------------------- smoke alarms
  const allLights = [...lights.values()].flat().map((l) => l.p);
  function smokeIn(r, prefer) {
    let best = null;
    for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
      const p = { x: r.x + (i * r.w) / 6, y: r.y + (j * r.h) / 6 };
      if (Math.min(p.x - r.x, r.x + r.w - p.x, p.y - r.y, r.y + r.h - p.y) < 500) continue;
      const clear = Math.min(...allLights.map((q) => dist(p, q)), Infinity);
      if (clear < 700) continue;
      const score = prefer ? dist(p, prefer) : -clear;
      if (!best || score < best.score) best = { p, score };
    }
    return best?.p ?? { x: r.x + r.w / 2 + 500, y: r.y + r.h / 2 };
  }
  const smokes = [];
  const halls = rooms.filter((r) => r.cls === "hall");
  const SM = pack.smoke;
  for (const r of SM ? rooms.filter((x) => SM.rooms.includes(x.cls)) : []) {
    const door = entrancesOf(r).find((en) => !en.exterior);
    const p = smokeIn(r, door ? door.item.at : null);
    smokes.push(p);
    esym("smoke", p);
    addCircuit("lq", "Lighting", r);
  }
  // Within reach of every bedroom door, along the hall.
  const reach = SM ? SM.hallWithin - 200 : 0;
  for (const en of SM ? entrances.filter((x) => x.type === "door" && (x.plus?.cls === "bedroom" || x.minus?.cls === "bedroom")) : []) {
    const hall = [en.plus, en.minus].find((x) => x && x.cls === "hall");
    if (!hall) continue;
    if (smokes.some((s) => inRoom(s) === hall && dist(s, en.item.at) <= reach)) continue;
    const horiz = hall.w >= hall.h;
    const ahead = reach * 0.65;
    const base = horiz ? { x: clamp(en.item.at.x + ahead, hall.x + 600, hall.x + hall.w - 600), y: hall.y + hall.h / 2 } : { x: hall.x + hall.w / 2, y: clamp(en.item.at.y + ahead, hall.y + 600, hall.y + hall.h - 600) };
    let p = base;
    for (const k of [0, -600, 600, -1200, 1200]) {
      const q = horiz ? { x: base.x + k, y: base.y } : { x: base.x, y: base.y + k };
      if (Math.min(...allLights.map((l) => dist(l, q))) >= 700 && dist(q, en.item.at) <= reach) { p = q; break; }
    }
    smokes.push(p);
    esym("smoke", p);
    addCircuit("lq", "Lighting", hall);
  }

  // ---------------------------------------------------------------- board + meter
  const front = entrances.find((en) => en.exterior && (en.plus?.cls === "entry" || en.minus?.cls === "entry")) ?? entrances.find((en) => en.exterior && en.type === "door");
  if (front) {
    const r = front.plus ?? front.minus;
    let best = null;
    for (const e of r.edges) {
      if (e.exterior) continue;
      for (const [a, b] of freeIntervals(e)) {
        for (let t = a + 400; t <= b - 400; t += 200) {
          const p = wallPoint(e, t, 110);
          const d = dist(p, front.item.at);
          if (d > 700 && (!best || d < best.d)) best = { e, t, p, d };
        }
      }
    }
    if (best) {
      esym("board", best.p, best.e.rot);
      occupy(best.e, best.t, 500);
    }
    const fe = edgeFor(r, front);
    if (fe && pack.meterOutside) {
      const h = hostedOn(fe, front.item);
      let t = h.c - h.w / 2 - 900;
      if (t < fe.lo + 400) t = h.c + h.w / 2 + 900;
      esym("meter", outsidePoint(fe, t, 160), fe.rot + 180);
    }
  }

  // ================================================================= plumbing
  const WATER = {
    kitchen_sink: { hot: true, cold: true, drain: "waste" },
    basin: { hot: true, cold: true, drain: "waste" },
    vanity: { hot: true, cold: true, drain: "waste" },
    bathtub: { hot: true, cold: true, drain: "waste" },
    shower: { hot: true, cold: true, drain: "waste" },
    laundry_sink: { hot: true, cold: true, drain: "waste" },
    bidet: { hot: true, cold: true, drain: "waste" },
    washer: { hot: true, cold: true, drain: "waste" },
    dishwasher: { hot: false, cold: true, drain: "waste" },
    wc: { hot: false, cold: true, drain: "soil" },
  };
  const fixtures = [];
  for (const f of furniture) {
    const spec = WATER[f.category];
    if (!spec) continue;
    const r = rooms.find((x) => x.id === f.room) ?? inRoom({ x: f.x + f.w / 2, y: f.y + f.h / 2 });
    if (!r) continue;
    let p = { x: f.x + f.w / 2, y: f.y + f.h / 2 };
    let back = null;
    for (const e of r.edges) {
      const span = fpEdgeTouch(f, e);
      if (span && (!back || (e.exterior && !back.exterior))) back = e;
    }
    if (back) {
      const face = back.fixed + (back.axis === "h" ? back.inward.y : back.inward.x) * (back.thick / 2);
      p = back.axis === "h" ? { x: f.x + f.w / 2, y: face + back.inward.y * 150 } : { x: face + back.inward.x * 150, y: f.y + f.h / 2 };
    }
    fixtures.push({ f, r, p, wallAxis: back?.axis ?? null, ...spec });
  }
  // Floor wastes where the pack asks for them (China: bathrooms and laundries), just off
  // the shower or bath towards the middle of the room.
  for (const r of rooms.filter((x) => pack.plumbing.floorDrains.includes(x.cls))) {
    const wetF = furnIn(r).find((f) => f.category === "shower" || f.category === "bathtub");
    const rc = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    let p = rc;
    if (wetF) {
      const c = centre(wetF);
      const dx = rc.x - c.x;
      const dy = rc.y - c.y;
      p = Math.abs(dx) > Math.abs(dy) ? { x: c.x + Math.sign(dx) * (wetF.w / 2 + 350), y: c.y } : { x: c.x, y: c.y + Math.sign(dy || 1) * (wetF.h / 2 + 350) };
    }
    psym("floordrain", p, 0, undefined, { fixture: "floor_drain" });
    fixtures.push({ f: { category: "floor_drain" }, r, p, hot: false, cold: false, drain: "waste" });
  }

  const hotRuns = [];
  const discharges = [];
  let drainage = null;
  let hotWater = null;
  if (fixtures.length) {
    const HW = pack.plumbing.hotWater ?? null;
    const DR = pack.plumbing.drainage ?? null;
    const wet = { x: fixtures.reduce((s, x) => s + x.p.x, 0) / fixtures.length, y: fixtures.reduce((s, x) => s + x.p.y, 0) / fixtures.length };
    const hall = halls.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h))[0];
    const horiz = hall ? hall.w >= hall.h : bbox.x1 - bbox.x0 >= bbox.y1 - bbox.y0;
    const spine = hall ? (horiz ? hall.y + hall.h / 2 : hall.x + hall.w / 2) : horiz ? wet.y : wet.x;
    // Cold, hot and tempered runs side by side along the spine.
    const across = (s, off) => (horiz ? { x: s, y: spine + off } : { x: spine + off, y: s });
    const cAt = (s) => across(s, -110);
    const hAt = (s) => across(s, 110);
    const tAt = (s) => across(s, 330);
    const trunkOf = { hot: hAt, tempered: tAt };
    const coord = (p) => (horiz ? p.x : p.y);
    const shift = (p, d) => (horiz ? { x: p.x + d, y: p.y } : { x: p.x, y: p.y + d });
    const toTrunk = (p, trunkPoint) => (horiz ? [p, { x: p.x, y: trunkPoint.y }] : [p, { x: trunkPoint.x, y: p.y }]);
    const sizeLabel = (size) => (size ? String(size) : undefined);

    // Hot water cylinder: a free corner of a laundry, cupboard, bathroom, entry or hall,
    // nearest the wet fixtures, clear of furniture and of every door's swept leaf.
    const sweeps = doors
      .map((d) => (d.doorKind && d.doorKind !== "hinged" && d.doorKind !== "double" ? null : doorSwing(d)))
      .filter(Boolean)
      .map((s) => {
        const xs = [s.hinge.x, s.farJamb.x, s.leafEnd.x, s.farJamb.x + s.leafEnd.x - s.hinge.x];
        const ys = [s.hinge.y, s.farJamb.y, s.leafEnd.y, s.farJamb.y + s.leafEnd.y - s.hinge.y];
        return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      });
    const R = 330;
    const boxHits = (p, b) => p.x + R > b.x0 && p.x - R < b.x1 && p.y + R > b.y0 && p.y - R < b.y1;
    let hwc = null;
    const rankOf = (r) => pack.plumbing.heaterRooms.indexOf(r.cls);
    for (const r of rooms.filter((x) => pack.plumbing.heaterRooms.includes(x.cls))) {
      if (r.w < 1100 || r.h < 1100) continue;
      for (const cx of [r.x + R + 120, r.x + r.w - R - 120]) for (const cy of [r.y + R + 120, r.y + r.h - R - 120]) {
        const p = { x: cx, y: cy };
        const hitsFurniture = furnIn(r).some((f) => boxHits(p, { x0: f.x, y0: f.y, x1: f.x + f.w, y1: f.y + f.h }));
        const hitsSwing = sweeps.some((b) => boxHits(p, b));
        const nearOpening = [...doors, ...openings].some((d) => dist(p, d.at) < d.width / 2 + R + 300);
        if (hitsFurniture || hitsSwing || nearOpening) continue;
        const score = rankOf(r) * 100000 + dist(p, wet);
        if (!hwc || score < hwc.score) hwc = { p, r, score };
      }
    }
    const hwcPin = pinOf("hwc");
    if (hwcPin) {
      const r = inRoom(hwcPin);
      if (!r) throw new Error("The plan's mep hwc at " + pt(hwcPin) + " is not inside a room.");
      hwc = { p: hwcPin, r, score: 0 };
    }
    if (hwc) {
      psym("hwc", hwc.p);
      esym("hwc", hwc.p);
      addCircuit("hw", "Hot water", hwc.r);
    }

    // Water toby at the street boundary, in line with the wet fixtures.
    const street = (P.site?.street ?? "south").toLowerCase();
    const sideOut = { south: { n: { x: 0, y: 1 }, face: outer.y1 }, north: { n: { x: 0, y: -1 }, face: outer.y0 }, east: { n: { x: 1, y: 0 }, face: outer.x1 }, west: { n: { x: -1, y: 0 }, face: outer.x0 } }[street] ?? { n: { x: 0, y: 1 }, face: outer.y1 };
    const streetH = sideOut.n.x === 0;
    let tobyAlong = streetH ? wet.x : wet.y;
    const frontDoorAt = front?.item.at;
    if (frontDoorAt && Math.abs((streetH ? frontDoorAt.x : frontDoorAt.y) - tobyAlong) < 900) tobyAlong += 1200;
    const toby = pinOf("toby") ?? (streetH ? { x: tobyAlong, y: sideOut.face + sideOut.n.y * 3200 } : { x: sideOut.face + sideOut.n.x * 3200, y: tobyAlong });
    psym("toby", toby);

    // Cold main to the spine.
    const tobyTrunk = cAt(coord(toby));
    const mainCold = streetH === horiz ? [toby, tobyTrunk] : [toby, horiz ? { x: toby.x, y: tobyTrunk.y } : { x: tobyTrunk.x, y: toby.y }];
    pline("cold", mainCold, undefined, { main: true, size: HW?.cold.main });

    // Hot water at fixtures for personal hygiene is held to 50 °C (G12/AS1 6.14.1), so with
    // the pack's hot water rules and a cylinder they take tempered water through a tempering
    // valve, and the kitchen and laundry take it straight from the cylinder. Each pipe is
    // the pack's size for the fixture it serves (G12/AS1 Table 4).
    const feedOf = (fx) => (HW && hwc && (HW.temperAll || HW.tempered.includes(fx.f.category)) ? "tempered" : "hot");
    const coldS = [coord(mainCold[mainCold.length - 1])];
    const taps = { hot: [], tempered: [] };
    for (const fx of fixtures) {
      // Hot and cold sit either side of the fixture centre, along the wall it backs onto,
      // so they can be set out apart on that wall.
      const alongX = fx.wallAxis ? fx.wallAxis === "h" : horiz;
      if (fx.cold) {
        const p = alongX ? { x: fx.p.x - 70, y: fx.p.y } : { x: fx.p.x, y: fx.p.y - 70 };
        pline("cold", toTrunk(p, cAt(coord(p))), undefined, { size: HW?.cold.branch });
        psym("cold_pt", p, 0, undefined, { fixture: fx.f.category, size: HW?.cold.branch });
        coldS.push(coord(p));
      }
      if (fx.hot) {
        const p = alongX ? { x: fx.p.x + 70, y: fx.p.y } : { x: fx.p.x, y: fx.p.y + 70 };
        const feed = feedOf(fx);
        const size = HW ? HW.pipe[fx.f.category] ?? HW.pipe.kitchen_sink : undefined;
        const branch = toTrunk(p, trunkOf[feed](coord(p)));
        pline(feed, branch, sizeLabel(size), { size });
        psym("hot_pt", p, 0, undefined, { fixture: fx.f.category, size, feed });
        taps[feed].push({ fx, s: coord(p), size, run: polyLen(branch) + (pack.setout.plumbing.supply[fx.f.category] ?? 500) + 300 });
      }
    }
    // The cylinder: cold in on one side, hot out on the other, and the tempering valve beside
    // it on the hot side, after at least 1 m of copper and within 2 m of the outlet
    // (G12/AS1 Figure 16 and Table 4).
    const feeds = {};
    if (hwc) {
      // With a tempering valve, the hot side faces into the room so the valve has space.
      const side = (taps.tempered.length && Math.sign(coord({ x: hwc.r.x + hwc.r.w / 2, y: hwc.r.y + hwc.r.h / 2 }) - coord(hwc.p))) || 1;
      const hp = shift(hwc.p, side * 120);
      const cp = shift(hwc.p, -side * 120);
      pline("cold", toTrunk(cp, cAt(coord(cp))), undefined, { size: HW?.cold.spine });
      coldS.push(coord(cp));
      if (taps.tempered.length) {
        const valve = shift(hwc.p, side * (R + 280));
        pline("hot", [hp, valve], undefined, { size: HW.pipe.toValve, copper: true });
        psym("tv", valve);
        const out = toTrunk(valve, tAt(coord(valve)));
        const size = Math.max(...taps.tempered.map((t) => t.size));
        pline("tempered", out, undefined, { size });
        feeds.tempered = { s: coord(valve), run: Math.max(dist(hp, valve), HW.copperMin) + polyLen(out) };
      }
      if (taps.hot.length) {
        const conn = toTrunk(hp, hAt(coord(hp)));
        const size = HW ? Math.max(...taps.hot.map((t) => t.size)) : undefined;
        pline("hot", conn, undefined, { size });
        feeds.hot = { s: coord(hp), run: polyLen(conn) };
      }
    }
    pline("cold", [cAt(Math.min(...coldS)), cAt(Math.max(...coldS))], undefined, { size: HW?.cold.spine });
    // Hot and tempered runs along the spine: each side of the feed is sized for the largest
    // fixture it serves, and each fixture's run from the cylinder is measured.
    for (const feed of ["hot", "tempered"]) {
      const list = taps[feed];
      if (!list.length) continue;
      const trunk = trunkOf[feed];
      const f = feeds[feed];
      const from = f ? f.s : Math.min(...list.map((t) => t.s));
      for (const dir of [-1, 1]) {
        const part = list.filter((t) => (t.s - from) * dir > 1);
        if (!part.length) continue;
        const end = dir < 0 ? Math.min(...part.map((t) => t.s)) : Math.max(...part.map((t) => t.s));
        const size = HW ? Math.max(...part.map((t) => t.size)) : undefined;
        pline(feed, [trunk(from), trunk(end)], sizeLabel(size), { size });
      }
      if (f) for (const t of list) hotRuns.push({ fixture: t.fx.f.category, room: t.fx.r.id, feed, length: Math.round(f.run + Math.abs(t.s - f.s) + t.run) });
    }
    // The relief valve drains run from the top of the cylinder down and out through the
    // nearest outside wall: about that far, plus 1.8 m of drop and three bends (G12/AS1 6.7.2).
    if (hwc && HW) {
      const out = Math.min(hwc.p.x - outer.x0, outer.x1 - hwc.p.x, hwc.p.y - outer.y0, outer.y1 - hwc.p.y);
      hotWater = { room: hwc.r.id, reliefLength: Math.round(out + 1800), reliefBends: 3 };
    }

    // Drainage: each fixture straight out through the nearest outside wall, gully traps for
    // wastes, then a drain round the outside of the house to the boundary connection.
    const OFF = DR?.offset ?? 800;
    const ring = { x0: outer.x0 - OFF, y0: outer.y0 - OFF, x1: outer.x1 + OFF, y1: outer.y1 + OFF };
    const W = ring.x1 - ring.x0, H = ring.y1 - ring.y0, PER = 2 * (W + H);
    const sOf = (p) => {
      if (Math.abs(p.y - ring.y0) < 2) return p.x - ring.x0;
      if (Math.abs(p.x - ring.x1) < 2) return W + (p.y - ring.y0);
      if (Math.abs(p.y - ring.y1) < 2) return W + H + (ring.x1 - p.x);
      return 2 * W + H + (ring.y1 - p.y);
    };
    const pOf = (s) => {
      s = ((s % PER) + PER) % PER;
      if (s <= W) return { x: ring.x0 + s, y: ring.y0 };
      if (s <= W + H) return { x: ring.x1, y: ring.y0 + (s - W) };
      if (s <= 2 * W + H) return { x: ring.x1 - (s - W - H), y: ring.y1 };
      return { x: ring.x0, y: ring.y1 - (s - 2 * W - H) };
    };
    const corners = [0, W, W + H, 2 * W + H];
    const exits = [];
    for (const fx of fixtures) {
      const faces = [
        { side: "north", d: fx.p.y - outer.y0, q: { x: fx.p.x, y: ring.y0 } },
        { side: "south", d: outer.y1 - fx.p.y, q: { x: fx.p.x, y: ring.y1 } },
        { side: "west", d: fx.p.x - outer.x0, q: { x: ring.x0, y: fx.p.y } },
        { side: "east", d: outer.x1 - fx.p.x, q: { x: ring.x1, y: fx.p.y } },
      ].map((f) => ({ ...f, d: f.d - (f.side === street ? 1500 : 0) })).sort((a, b) => a.d - b.d);
      exits.push({ fx, q: faces[0].q, side: faces[0].side });
    }
    // Routes along the drain line, from one point on it to another the shorter way round.
    const ringPath = (a, b) => {
      const fwd = (((b - a) % PER) + PER) % PER;
      const dir = fwd <= PER - fwd ? 1 : -1;
      const len = Math.min(fwd, PER - fwd);
      const end = a + dir * len;
      const turns = corners
        .flatMap((c) => [c - PER, c, c + PER])
        .filter((c) => (c - a) * dir > 1 && (end - c) * dir > 1)
        .sort((x, y) => (x - y) * dir);
      return { pts: [pOf(a), ...turns.map(pOf), pOf(end)], len };
    };
    // A symbol the plan places off the drain line is drawn on its nearest point.
    const onRing = (p) =>
      [
        { x: clamp(p.x, ring.x0, ring.x1), y: ring.y0 },
        { x: clamp(p.x, ring.x0, ring.x1), y: ring.y1 },
        { x: ring.x0, y: clamp(p.y, ring.y0, ring.y1) },
        { x: ring.x1, y: clamp(p.y, ring.y0, ring.y1) },
      ].reduce((a, b) => (dist(p, b) < dist(p, a) ? b : a));
    const snapped = (kind, p) => {
      const q = onRing(p);
      if (dist(p, q) > 300) warnings.push("The plan's mep " + kind + " at " + pt(p) + " is " + (dist(p, q) / 1000).toFixed(1) + " m off the drain line, which runs " + OFF + " mm out from the walls; it is drawn on the line.");
      return q;
    };

    // Gully traps, where the pack uses them. The plan can place them (mep gully, mep org) and
    // each waste goes to the nearest along the drain line; otherwise there is one per cluster
    // of wastes on the same side. Without gully traps each waste runs straight out to the
    // drain, like the WC.
    const usesGullies = pack.plumbing.trap === "gully";
    const gullyPins = P.pins.filter((x) => x.kind === "gully" || x.kind === "org");
    if (gullyPins.length && !usesGullies) throw new Error("The " + pack.name + " rules have no gully traps, so the plan cannot place mep gully or mep org.");
    const wastes = exits.filter((x) => x.fx.drain === "waste" && usesGullies);
    const gullies = [];
    if (gullyPins.length) {
      for (const pin of gullyPins) gullies.push({ q: snapped(pin.kind, pin.at), members: [], placedOrg: pin.kind === "org" });
      for (const ex of wastes) {
        const s = sOf(ex.q);
        gullies.reduce((a, b) => (ringPath(s, sOf(b.q)).len < ringPath(s, sOf(a.q)).len ? b : a)).members.push(ex);
      }
    } else {
      for (const ex of wastes) {
        const g = gullies.find((g) => g.side === ex.side && dist(g.q, ex.q) < 1800);
        if (g) g.members.push(ex);
        else gullies.push({ side: ex.side, q: ex.q, members: [ex] });
      }
      for (const g of gullies) g.q = pOf(g.members.reduce((t, m) => t + sOf(m.q), 0) / g.members.length);
    }

    // Each fixture's discharge pipe. With the pack's drainage rules it gets discharge units,
    // a size and fall, and its own vent where G13/AS1 Table 5 asks for one (Tables 2, 4, 5
    // and 6). A table column is read at the given fall or the next flatter one. Runs and
    // symbols are drawn once the drain is laid out, so only unusual sizes are marked.
    const capAt = (caps, fall) => {
      const col = Object.keys(caps).map(Number).filter((n) => n >= fall).sort((a, b) => a - b)[0];
      return col === undefined ? 0 : caps[col];
    };
    const sizeFor = (table, du, min, fall) => {
      for (const size of Object.keys(table).map(Number).sort((a, b) => a - b)) if (size >= min && capAt(table[size], fall) >= du) return size;
      return null;
    };
    const drainRuns = [];
    const drainSyms = [];
    function discharge(fx, route) {
      const u = DR?.units[fx.f.category];
      const h = pack.setout.plumbing.waste[fx.f.category];
      const drop = (typeof h === "number" ? h : 0) + 300;
      const soil = fx.drain === "soil";
      const d = { fixture: fx.f.category, room: fx.r.id, du: u?.du ?? 0, length: Math.round(polyLen(route) + drop), route };
      if (DR && u) {
        d.fall = soil ? DR.wcFall : DR.pipeFall;
        d.size = soil ? Math.max(DR.soilPipe, u.min) : sizeFor(DR.pipes, u.du, u.min, d.fall);
        if (!d.size || capAt(DR.pipes[d.size], d.fall) < d.du) {
          throw new Error("No discharge pipe in G13/AS1 Table 4 carries the " + (pack.fixtures[fx.f.category] ?? fx.f.category) + "'s " + d.du + " discharge units at 1:" + d.fall + "; set a steeper fall.");
        }
        const limit = soil ? DR.soilVentOver[d.size] : DR.wasteVentOver;
        if (limit != null && d.length > limit) d.vent = "long";
        else if (d.size === 32 && drop > 1500) d.vent = "drop";
      }
      drainRuns.push({ kind: soil ? "soil" : "waste", pts: route, size: d.size, fall: d.fall, drop });
      fx.discharge = d;
      discharges.push(d);
      return d;
    }
    for (const g of gullies) {
      g.du = 0;
      for (const m of g.members) g.du += discharge(m.fx, [m.fx.p, ...ringPath(sOf(m.q), sOf(g.q)).pts]).du;
      if (!g.members.length) warnings.push("The gully at " + pt(g.q) + " takes no waste; a gully trap needs at least one discharge pipe so its seal stays full (G13/AS2 3.3.1).");
    }
    const soilExits = exits.filter((x) => x.fx.drain === "soil" || !usesGullies);
    const nodes = [
      ...gullies.map((g) => (g.node = { q: g.q, du: g.du, gully: g })),
      ...soilExits.map((x) => {
        const d = discharge(x.fx, [x.fx.p, x.q]);
        return { q: x.q, du: d.du, soil: x.fx.drain === "soil", discharge: d };
      }),
    ];
    const totalDu = nodes.reduce((t, n) => t + n.du, 0);
    const anySoil = nodes.some((n) => n.soil);

    // Boundary connection: where the plan puts it (mep sewer), or on the street side clear of
    // the toby.
    let D;
    let S;
    const sewerPin = pinOf("sewer");
    if (sewerPin) {
      S = sewerPin;
      D = onRing(S);
    } else {
      const streetRingPt = (t) => (streetH ? { x: t, y: street === "south" ? ring.y1 : ring.y0 } : { x: street === "east" ? ring.x1 : ring.x0, y: t });
      const streetNodes = nodes.map((n) => n.q).filter((q) => (streetH ? Math.abs(q.y - streetRingPt(0).y) < 2 : Math.abs(q.x - streetRingPt(0).x) < 2));
      let dAlong = streetNodes.length ? streetNodes.reduce((t, q) => t + (streetH ? q.x : q.y), 0) / streetNodes.length : streetH ? wet.x : wet.y;
      const tobyT = streetH ? toby.x : toby.y;
      if (Math.abs(dAlong - tobyT) < 1500) dAlong = tobyT + (dAlong >= tobyT ? 1500 : -1500);
      const lo = streetH ? ring.x0 + 300 : ring.y0 + 300;
      const hi = streetH ? ring.x1 - 300 : ring.y1 - 300;
      dAlong = clamp(dAlong, lo, hi);
      D = streetRingPt(dAlong);
      S = add(D, sideOut.n, 2400);
    }
    const sD = sOf(D);
    const toBoundary = dist(D, S);

    // The drain: from the head on each side of D, the shorter way round, past every gully and
    // WC on that side.
    const sides = new Map();
    for (const n of nodes) {
      n.s = sOf(n.q);
      const fwd = (((sD - n.s) % PER) + PER) % PER;
      n.dir = fwd <= PER - fwd ? 1 : -1;
      n.toD = Math.min(fwd, PER - fwd);
      if (!sides.has(n.dir)) sides.set(n.dir, []);
      sides.get(n.dir).push(n);
    }
    const legs = [];
    for (const list of sides.values()) {
      const headNode = list.reduce((a, b) => (b.toD > a.toD ? b : a));
      if (headNode.toD < 1) continue;
      legs.push({ path: ringPath(headNode.s, sD).pts, headNode, list, length: Math.round(headNode.toD), du: list.reduce((t, n) => t + n.du, 0), soil: list.some((n) => n.soil) });
    }
    // The fall: the pack's, or with the council connection's depth known, the steepest even
    // fall that reaches it from the cover at the far head (G13/AS2 3.5). Drains are at least
    // 100 mm where they take a WC (AS2 3.6.2), and sized for their load (AS2 Table 2).
    const minSize = (soil) => Math.max(DR?.drainMin ?? 100, soil ? 100 : 80);
    let fall = DR?.drainFall;
    let connection = null;
    if (DR && DR.connectionDepth != null) {
      const run = Math.max(0, ...legs.map((l) => l.length)) + toBoundary;
      connection = { depth: DR.connectionDepth, run: Math.round(run) };
      let size = minSize(anySoil);
      for (let i = 0; i < 3; i++) {
        const room = DR.connectionDepth - (DR.cover + size);
        const n = room > 0 ? Math.max(20, Math.ceil(run / room)) : Infinity;
        const fits = Number.isFinite(n) ? sizeFor(DR.drains, totalDu, minSize(anySoil), n) : null;
        if (!fits) {
          connection.tooShallow = true;
          fall = DR.drainFall;
          break;
        }
        fall = n;
        if (fits === size) break;
        size = fits;
      }
    }
    for (const leg of legs) {
      leg.fall = fall;
      if (DR) {
        leg.size = sizeFor(DR.drains, leg.du, minSize(leg.soil), fall);
        if (!leg.size) throw new Error("No drain in G13/AS2 Table 2 carries " + leg.du + " discharge units at 1:" + fall + "; set a steeper fall.");
        leg.headDepth = DR.cover + leg.size;
        leg.endDepth = Math.round(leg.headDepth + leg.length / fall);
      }
      drainRuns.push({ kind: "drain", pts: leg.path, size: leg.size, fall });
    }
    const outSize = DR ? Math.max(sizeFor(DR.drains, totalDu, minSize(anySoil), fall) ?? 0, ...legs.map((l) => l.size)) : undefined;
    const atD = DR ? Math.max(DR.cover + outSize, ...legs.map((l) => l.endDepth)) : null;
    const atBoundary = DR ? Math.round(atD + toBoundary / fall) : null;
    if (connection) {
      connection.fall = fall;
      connection.reached = atBoundary;
      // At the steepest table fall the drain can still arrive short of a deep connection.
      connection.extraDrop = !connection.tooShallow && fall === 20 ? Math.max(0, DR.connectionDepth - atBoundary) : 0;
    }

    // Access points (G13/AS2 5.7.4): where the legs join and the drain turns for the
    // boundary, just inside the boundary, at every turn and along long straight runs. The
    // head of each leg gets one too, except a gully trap on a branch under 2 m.
    for (const leg of legs) {
      const gullyHead = leg.headNode.gully;
      if (DR && gullyHead && leg.length < 2000) gullyHead.tag = pack.text.depthTag(leg.headDepth);
      else drainSyms.push(["io", gullyHead ? pointAlong(leg.path, 650) : leg.path[0], DR ? pack.text.depthTag(leg.headDepth) : undefined]);
      for (const c of leg.path.slice(1, -1)) drainSyms.push(["io", c]);
    }
    if (DR) {
      if (legs.length) drainSyms.push(["io", D, pack.text.depthTag(atD)]);
      if (toBoundary > DR.boundaryAccess + 200) drainSyms.push(["io", pointAlong([S, D], DR.boundaryAccess)]);
      for (const pts of [...legs.map((l) => l.path), [D, S]]) {
        for (let i = 1; i < pts.length; i++) {
          const L = dist(pts[i - 1], pts[i]);
          for (let k = DR.accessEvery; k < L - 1000; k += DR.accessEvery) drainSyms.push(["io", pointAlong([pts[i - 1], pts[i]], k)]);
        }
      }
    }
    // The gully nearest the boundary connection relieves an overflowing drain outside the
    // house (G13/AS2 3.3.2), unless the plan names one (mep org).
    const org = DR && gullies.length ? gullies.find((g) => g.placedOrg) ?? gullies.reduce((a, b) => (b.node.toD < a.node.toD ? b : a)) : null;
    for (const g of gullies) drainSyms.push([g === org ? "org" : "gully", g.q, g.tag]);
    // Vents. The main drain (the longest leg) takes an open vent a little below its head and a
    // branch over the pack's length takes one sized for its load (G13/AS2 4.1 and 4.2, G13/AS1
    // Table 6); each goes at the first clear spot within 10 m of the head. A WC needs its own
    // vent on a branch without one, or on a drain flatter than 1:60 (G13/AS1 Table 5).
    if (DR) {
      const main = legs.length ? legs.reduce((a, b) => (b.length > a.length ? b : a)) : null;
      for (const leg of legs) {
        const size = leg === main ? DR.mainVent : leg.length > DR.branchVentOver ? DR.branchVent.find(([max]) => leg.du <= max)[1] : null;
        if (!size) continue;
        leg.vent = size;
        const reach = Math.min(leg.length - 300, DR.branchVentOver - 500);
        let at = pointAlong(leg.path, Math.min(600, leg.length / 2));
        for (let d = 600; d <= reach; d += 150) {
          const p = pointAlong(leg.path, d);
          if (drainSyms.every(([, q]) => dist(p, q) >= 700)) {
            at = p;
            break;
          }
        }
        drainSyms.push(["vent", at, String(size), { vent: leg === main ? "main" : "branch", size }]);
      }
      for (const leg of legs) {
        for (const n of leg.list) if (n.soil && !n.discharge.vent && !leg.vent) n.discharge.vent = "branch";
      }
      for (const n of nodes) if (n.soil && !n.discharge.vent && fall > 60) n.discharge.vent = "flat";
      for (const d of discharges.filter((x) => x.vent)) {
        d.ventSize = DR.fixtureVent[d.size];
        drainSyms.push(["vent", pointAlong(d.route, 400), String(d.ventSize), { vent: "fixture", size: d.ventSize }]);
      }
    }
    // A short run to the sewer leaves no room for its name; the legend names the connection.
    const toSewer = { kind: "drain", pts: [D, S], size: outSize, fall, sewer: toBoundary >= 2000 };
    drainRuns.push(toSewer);

    // Each kind's usual size and fall goes in the legend; runs that differ are marked.
    const typical = {};
    if (DR) {
      for (const kind of ["waste", "soil", "drain"]) {
        const tally = new Map();
        for (const r of drainRuns.filter((x) => x.kind === kind && x.size)) {
          const key = pack.text.pipeLabel(r.size, r.fall);
          tally.set(key, (tally.get(key) ?? 0) + polyLen(r.pts));
        }
        if (tally.size) typical[kind] = [...tally].sort((a, b) => b[1] - a[1])[0][0];
      }
    }
    for (const r of drainRuns) {
      const mark = r.size && pack.text.pipeLabel(r.size, r.fall) !== typical[r.kind] ? pack.text.pipeLabel(r.size, r.fall) : null;
      const label = r.sewer ? pack.text.toSewer + (mark ? ", " + mark : "") : mark ?? undefined;
      pline(r.kind, r.pts, label, { size: r.size, fall: r.fall, drop: r.drop });
    }
    // A symbol's tag sits below it, or above where a run leaves it downwards.
    const runsBelow = (p, dir) =>
      drainRuns.some((r) =>
        r.pts.some((b, i) => {
          const a = r.pts[i - 1];
          if (!a || Math.abs(a.x - b.x) > 1 || Math.abs(a.x - p.x) > 1) return false;
          const lo = Math.min(a.y, b.y);
          const hi = Math.max(a.y, b.y);
          return dir > 0 ? hi > p.y + 10 && lo <= p.y + 1 : lo < p.y - 10 && hi >= p.y - 1;
        }),
      );
    const tagTurn = (p, tag) => (tag && runsBelow(p, 1) && !runsBelow(p, -1) ? 180 : 0);
    const sewerTag = DR ? pack.text.depthTag(atBoundary) : undefined;
    for (const [kind, p, tag, meta] of drainSyms) psym(kind, p, tagTurn(p, tag), tag, meta);
    psym("sewer", S, tagTurn(S, sewerTag), sewerTag);
    for (const d of discharges) delete d.route;
    if (DR) {
      drainage = {
        du: totalDu,
        size: outSize,
        fall,
        headDepth: Math.min(...legs.map((l) => l.headDepth), atD),
        boundaryDepth: atBoundary,
        legs: legs.map((l) => ({ length: l.length, du: l.du, size: l.size, fall: l.fall, headDepth: l.headDepth, endDepth: l.endDepth, vent: l.vent ?? null })),
        overflowGully: !!org,
        typical,
        connection,
        offset: OFF,
        trenchBottom: atD + DR.bedding,
        trenchEdge: Math.round(OFF - (outSize + 200) / 2),
      };
    }
  }

  // ---------------------------------------------------------------- legends and schedules
  // Two columns beside the plan: symbols and runs, then the schedule and the notes.
  const colA = outer.x1 + 2400;
  const colB = colA + 7600;
  const ROW = 660;
  function legend(list, title, syms, runs, extra, notes) {
    let y = outer.y0;
    list.push("mepnote at " + pt({ x: colA - 400, y }) + " bold " + JSON.stringify(title));
    y += ROW * 1.6;
    const top = y;
    for (const k of Object.keys(SYMBOLS)) if (syms.has(k)) {
      const glyph = pack.glyphs?.[k] ? " label " + JSON.stringify(pack.glyphs[k]) : "";
      list.push("mepnote at " + pt({ x: colA, y }) + " symbol " + JSON.stringify(k) + glyph + " " + JSON.stringify(pack.symbols[k] ?? SYMBOLS[k].name));
      y += ROW;
    }
    for (const k of Object.keys(LINES)) if (runs.has(k)) {
      list.push("mepnote at " + pt({ x: colA, y }) + " run " + JSON.stringify(k) + " " + JSON.stringify(pack.lines[k] ?? LINES[k].name));
      y += ROW;
    }
    y = top;
    for (const row of extra) {
      if (row.gap) y += ROW * 0.6;
      list.push("mepnote at " + pt({ x: colB, y }) + (row.bold ? " bold " : " ") + JSON.stringify(row.text));
      y += ROW * (row.bold ? 1.3 : 1);
    }
    y += ROW;
    for (const n of notes) {
      list.push("mepnote at " + pt({ x: colB, y }) + " color \"#b91c1c\" " + JSON.stringify(n));
      y += ROW;
    }
  }
  const schedule = [{ text: pack.text.circuitHeading, bold: true }];
  for (const k of pack.circuits.order) {
    const c = circuits.get(k);
    if (!c) continue;
    schedule.push({ text: k + "  " + pack.circuits.names[k] + "  (" + c.count + ")" });
  }
  legend(E, pack.text.electricalTitle, used.e, used.el, schedule, pack.text.electricalNotes);
  const fxCount = new Map();
  for (const fx of fixtures) fxCount.set(fx.f.category, (fxCount.get(fx.f.category) ?? 0) + 1);
  const fxRows = [{ text: pack.text.fixturesHeading, bold: true }];
  for (const [k, n] of fxCount) {
    const du = pack.plumbing.drainage?.units[k]?.du;
    fxRows.push({ text: pack.text.count(n, pack.fixtures[k] ?? k.replace(/_/g, " ")) + (du ? pack.text.unitsEach(du, n) : "") });
  }
  const hotRules = pack.plumbing.hotWater;
  if (hotRules && hotRuns.length) {
    fxRows.push(
      ...pack.text.hotWaterRows({
        longest: Math.max(...hotRuns.map((r) => r.length)),
        limit: hotRules.maxRun,
        tempered: hotRuns.some((r) => r.feed === "tempered"),
        temperAll: hotRules.temperAll,
        maxTemp: hotRules.maxTemp,
        supplyName: hotRules.supplies[hotRules.supply].name,
        cold: hotRules.cold,
      }),
    );
  }
  if (drainage) fxRows.push(...pack.text.drainageRows(drainage));
  legend(Pl, pack.text.plumbingTitle, used.p, used.pl, fxRows, pack.text.plumbingNotes);

  return {
    electrical: E,
    plumbing: Pl,
    pack: pack.id,
    points,
    runs,
    fixtures: fixtures.map((x) => ({ category: x.f.category, room: x.r.id, p: x.p, drain: x.drain, hot: x.hot, cold: x.cold, size: x.discharge?.size ?? null })),
    hotRuns,
    hotWater,
    discharges,
    drainage,
    warnings,
    pinSpans: P.pins.map((x) => x.span),
    context: { rooms, outer, bbox, walls: P.ir.walls, doors, windows, openings, north: P.ir.north ?? "up", lightingRole: Object.fromEntries(rooms.map((r) => [r.id, lightingCircuit(r)])) },
    summary: {
      lights: [...lights.values()].flat().length,
      outlets: [...outletsByRoom.values()].flat().length,
      smokes: smokes.length,
      circuits: [...circuits.values()].map((c) => ({ name: c.name, count: c.count })),
      fixtures: fixtures.length,
    },
  };
}

