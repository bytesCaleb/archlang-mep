// Setting-out schedule and material take-off, from the services design and the plan.
// Everything is measured from the drawing; heights and allowances come from the rule pack.
// The quantities are estimates for pricing and ordering, not a substitute for measuring
// on site.

const r10 = (n) => Math.round(n / 10) * 10;
const up = (n, step = 1) => Math.ceil(n / step - 1e-9) * step;
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const polyLen = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

// What a tag on the drawing is for, in the words a schedule uses.
const ROLE_WORDS = {
  ext: "exterior lights",
  oven: "oven / hob",
  rangehood: "rangehood",
  dishwasher: "dishwasher",
  fridge: "fridge",
  towelRail: "heated towel rail",
  washer: "washing machine",
  tv: "TV",
  heatPump: "heat pump",
  airCon: "air conditioner",
  waterHeater: "water heater",
  outdoor: "outdoor, weatherproof",
};
// The order an electrician lists fittings in.
const ELEC_ORDER = ["downlight", "light", "extlight", "switch", "switch2", "outlet", "dedicated", "data", "smoke", "fan", "board", "meter", "heatpump", "heatpump_out", "hwc"];
// Items another trade supplies: the electrician only wires to them.
const BY_OTHERS = { heatpump: "Heat pump installer supplies the unit; listed for wiring", heatpump_out: "Heat pump installer supplies the unit; listed for wiring", hwc: "Plumber supplies the cylinder; listed for wiring" };

export function buildTakeoff(design, pack) {
  if (!pack.takeoff) throw new Error("No take-off for the " + pack.name + " rules: the take-off names New Zealand products and standards, so it is available with the nz rules only.");
  const S = pack.setout;
  const H = S.heights;
  const { rooms, outer, walls, doors } = design.context;
  const northUp = (design.context.north ?? "up") === "up";
  const SIDE = northUp ? { top: "North", bottom: "South", left: "West", right: "East" } : { top: "Top", bottom: "Bottom", left: "Left", right: "Right" };
  const tagRole = Object.fromEntries(Object.entries(pack.tags).filter(([, v]) => v).map(([k, v]) => [v, k]));
  const roomOf = (p) => rooms.find((r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) ?? null;
  const edge = (r, name) => r.edges.find((e) => e.name === name);
  const inner = (r) => {
    const x0 = r.x + edge(r, "left").thick / 2;
    const y0 = r.y + edge(r, "top").thick / 2;
    const x1 = r.x + r.w - edge(r, "right").thick / 2;
    const y1 = r.y + r.h - edge(r, "bottom").thick / 2;
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  };
  const nearestEdge = (r, p) =>
    r.edges.reduce((best, e) => {
      const d = Math.abs((e.axis === "h" ? p.y : p.x) - e.fixed);
      return !best || d < best.d ? { e, d } : best;
    }, null).e;
  const startCorner = (axis) => (axis === "h" ? SIDE.left : SIDE.top);

  // Where a point is, in the terms a tradesperson measures on site.
  function locate(p) {
    const r = roomOf(p);
    if (r) return { room: r, kind: "inside" };
    const faces = [
      { side: "top", d: outer.y0 - p.y, along: p.x - outer.x0, axis: "h" },
      { side: "bottom", d: p.y - outer.y1, along: p.x - outer.x0, axis: "h" },
      { side: "left", d: outer.x0 - p.x, along: p.y - outer.y0, axis: "v" },
      { side: "right", d: p.x - outer.x1, along: p.y - outer.y0, axis: "v" },
    ].sort((a, b) => b.d - a.d);
    return { room: null, kind: "outside", face: faces[0] };
  }
  function wallRow(r, p, wall = null) {
    const e = (wall && r.edges.find((x) => x.axis === wall.axis && Math.abs(x.fixed - wall.fixed) < 2)) ?? nearestEdge(r, p);
    const box = inner(r);
    const along = e.axis === "h" ? p.x - box.x0 : p.y - box.y0;
    return { surface: SIDE[e.name] + " wall", from: startCorner(e.axis) + " inside corner", along: r10(along), across: null };
  }
  function planRow(r, p, surface) {
    const box = inner(r);
    return { surface, from: SIDE.left + " wall / " + SIDE.top + " wall", along: r10(p.x - box.x0), across: r10(p.y - box.y0) };
  }
  function outsideRow(face, surface) {
    return {
      surface: surface + ", " + SIDE[face.side] + " side",
      from: startCorner(face.axis) + " outside corner / out from wall",
      along: r10(face.along),
      across: r10(Math.max(0, face.d)),
    };
  }

  // ---------------------------------------------------------------- electrical setting-out
  const CEILING = new Set(["light", "downlight", "smoke"]);
  function elecHeight(p, r) {
    const role = tagRole[p.tag];
    switch (p.kind) {
      case "switch":
      case "switch2":
        return H.switch;
      case "outlet":
        if (role === "outdoor") return H.outdoorOutlet;
        if (r?.cls === "kitchen") return H.bench;
        if (r?.cls === "bath") return H.bathOutlet;
        return H.outlet;
      case "dedicated":
        return H[role] ?? H.bench;
      case "data":
        return H.data;
      case "board":
        return H.board;
      case "meter":
        return H.meter;
      case "heatpump":
        return H.heatpumpIndoor;
      case "extlight":
        return H.extlight;
      case "fan":
        return role === "rangehood" ? H.rangehood : "ceiling";
      case "hwc":
        return "floor";
      case "heatpump_out":
        return "ground";
      default:
        return CEILING.has(p.kind) ? "ceiling" : null;
    }
  }
  const lightingName = (r) => (r ? pack.circuits.map[design.context.lightingRole[r.id]] : null);
  const itemName = (p) => {
    const role = tagRole[p.tag];
    if (p.kind === "fan") return role === "rangehood" ? "Rangehood point" : "Extractor fan";
    if (p.kind === "hwc") return "Hot water cylinder connection";
    if (p.kind === "data") return pack.symbols.data;
    const base = pack.symbols[p.kind] ?? p.kind;
    if (!p.tag) return base;
    return base + " - " + (ROLE_WORDS[role] ?? p.tag);
  };
  const roomOrder = new Map(rooms.map((r, i) => [r.id, i]));

  const elecRows = [];
  for (const p of design.points.filter((x) => x.trade === "electrical")) {
    const loc = locate(p.p);
    const r = loc.room;
    const height = elecHeight(p, r);
    let where;
    if (!r && p.kind === "heatpump_out") where = outsideRow(loc.face, "Ground");
    else if (!r) where = { ...outsideRow(loc.face, "Outside wall"), from: startCorner(loc.face.axis) + " outside corner", across: null };
    else if (height === "ceiling") where = planRow(r, p.p, "Ceiling");
    else if (height === "floor") where = planRow(r, p.p, "Floor");
    else where = wallRow(r, p.p);
    const circuit = p.circuit ?? (p.kind === "switch" || p.kind === "switch2" ? lightingName(r) : null);
    elecRows.push({ room: r ? r.label : "Outside", roomIndex: r ? roomOrder.get(r.id) : 99, item: itemName(p), circuit, ...where, height, point: p, at: p.p });
  }

  // ---------------------------------------------------------------- plumbing setting-out
  const fxName = (k) => pack.fixtures[k] ?? k.replace(/_/g, " ");
  const ventName = (p) =>
    p.vent === "fixture" ? "Fixture vent " + p.size + " mm or air admittance valve" : (p.vent === "main" ? "Main drain vent " : "Branch drain vent ") + p.size + " mm, open to air";
  const plumbRows = [];
  for (const p of design.points.filter((x) => x.trade === "plumbing")) {
    const loc = locate(p.p);
    const r = loc.room;
    let height = null;
    let item = p.kind === "vent" ? ventName(p) : pack.symbols[p.kind] ?? p.kind;
    if (p.kind === "cold_pt" || p.kind === "hot_pt") {
      height = S.plumbing.supply[p.fixture] ?? 500;
      item = (p.feed === "tempered" ? pack.text.temperedPoint ?? item : item) + " - " + fxName(p.fixture);
    } else if (p.kind === "floordrain" || p.kind === "hwc") height = "floor";
    else if (!r) height = "ground";
    let where;
    if (!r) where = outsideRow(loc.face, "Site");
    else if (height === "floor") where = planRow(r, p.p, "Floor");
    else if (p.kind === "tv") where = planRow(r, p.p, "Beside cylinder");
    else where = wallRow(r, p.p, p.wall);
    plumbRows.push({ room: r ? r.label : "Outside", roomIndex: r ? roomOrder.get(r.id) : 99, item, circuit: null, ...where, height, point: p, at: p.p });
  }
  // Waste outlets, one per draining fixture.
  for (const fx of design.fixtures) {
    if (fx.category === "floor_drain") continue;
    const r = rooms.find((x) => x.id === fx.room);
    const h = S.plumbing.waste[fx.category] ?? 400;
    const name = (fx.drain === "soil" ? pack.lines.soil : pack.lines.waste) + (fx.size ? " " + fx.size + " mm" : "") + " - " + fxName(fx.category);
    const where = h === "floor" ? planRow(r, fx.p, "Floor") : h === "sink" ? { surface: "Under sink", from: "-", along: null, across: null } : wallRow(r, fx.p);
    plumbRows.push({ room: r.label, roomIndex: roomOrder.get(r.id), item: name, circuit: null, ...where, height: h === "sink" ? null : h, point: null, at: fx.p, wasteOutlet: true });
  }

  const sortRows = (rows) =>
    rows.sort((a, b) => a.roomIndex - b.roomIndex || String(a.surface).localeCompare(String(b.surface)) || (a.along ?? 0) - (b.along ?? 0));
  sortRows(elecRows);
  sortRows(plumbRows);
  elecRows.forEach((row, i) => (row.id = "E" + String(i + 1).padStart(2, "0")));
  plumbRows.forEach((row, i) => (row.id = "P" + String(i + 1).padStart(2, "0")));

  // ---------------------------------------------------------------- electrical materials
  const elecItems = new Map();
  const count = (map, key, unit, note, extra = {}) => {
    const it = map.get(key) ?? { item: key, qty: 0, unit, note, ...extra };
    it.qty += 1;
    map.set(key, it);
  };
  for (const row of elecRows) {
    const k = row.point.kind;
    count(elecItems, row.item, "ea", BY_OTHERS[k] ?? "", { rank: ELEC_ORDER.indexOf(k), by: BY_OTHERS[k] ? "others" : undefined });
  }
  const wallMounted = elecRows.filter((r) => typeof r.height === "number" && ["switch", "switch2", "outlet", "dedicated", "data"].includes(r.point.kind)).length;
  const elecLines = [...elecItems.values()]
    .sort((a, b) => (a.rank < 0 ? 99 : a.rank) - (b.rank < 0 ? 99 : b.rank) || a.item.localeCompare(b.item))
    .map(({ rank, ...x }) => ({ ...x, group: "Fittings and points" }));
  elecLines.push({ group: "Fittings and points", item: "Flush box / mounting bracket", qty: wallMounted, unit: "ea", note: "One per wall-mounted switch, outlet and data point" });

  // Cable: each circuit chained from the switchboard through its points (rectangular route
  // through the ceiling), plus a drop to every wall point.
  const board = design.points.find((p) => p.kind === "board")?.p ?? { x: (outer.x0 + outer.x1) / 2, y: (outer.y0 + outer.y1) / 2 };
  const roleOf = Object.fromEntries(Object.entries(pack.circuits.map).map(([role, name]) => [name, role]));
  const SIZE = { lp: 1.5, lq: 1.5, pk: 2.5, pg: 2.5, pb: 2.5, pw: 2.5, pl: 2.5, ex: 2.5, ac: 2.5, hw: 2.5, hp: 4, ov: 6 };
  const byCircuit = new Map();
  for (const row of elecRows) {
    if (!row.circuit) continue;
    if (!byCircuit.has(row.circuit)) byCircuit.set(row.circuit, []);
    byCircuit.get(row.circuit).push(row);
  }
  const cableBySize = new Map();
  const circuitRows = [];
  const rcd = pack.circuits.rcd;
  for (const name of pack.circuits.order) {
    const rows = byCircuit.get(name);
    if (!rows) continue;
    let at = board;
    let run = 0;
    const left = rows.map((r) => r.point.p);
    while (left.length) {
      let bi = 0;
      left.forEach((q, i) => {
        if (manhattan(at, q) < manhattan(at, left[bi])) bi = i;
      });
      run += manhattan(at, left[bi]);
      at = left.splice(bi, 1)[0];
    }
    let drops = 0;
    for (const r of rows) drops += typeof r.height === "number" ? Math.max(0, S.ceiling - r.height) : 300;
    const metres = up(((run + drops) / 1000) * (1 + S.allowance.cable), 5);
    const size = SIZE[roleOf[name]] ?? 2.5;
    cableBySize.set(size, (cableBySize.get(size) ?? 0) + metres);
    circuitRows.push({ circuit: name, name: pack.circuits.names[name], points: rows.length, metres, size, rcd: !!rcd && rcd.circuits.includes(name) });
  }
  for (const [size, metres] of [...cableBySize].sort((a, b) => a[0] - b[0])) {
    elecLines.push({ group: "Cable", item: "Cable " + size + " mm² (type and size by electrician)", qty: metres, unit: "m", note: "Route length from the switchboard, plus drops and " + Math.round(S.allowance.cable * 100) + "% allowance" });
  }

  // ---------------------------------------------------------------- plumbing materials
  // Pipe by kind and size, measured along the drawn runs, with the rise to each outlet and
  // the drop from each waste.
  const plumbLines = [];
  const pipes = new Map();
  const addPipe = (kind, size, mm, flags = {}, turns = 0) => {
    const key = [kind, size ?? "", flags.main ? "main" : "", flags.copper ? "copper" : ""].join("|");
    const it = pipes.get(key) ?? { kind, size, main: !!flags.main, copper: !!flags.copper, mm: 0, bends: 0 };
    it.mm += mm;
    it.bends += turns;
    pipes.set(key, it);
  };
  for (const run of design.runs.filter((x) => x.trade === "plumbing")) addPipe(run.kind, run.size, polyLen(run.pts) + (run.drop ?? 0), run, Math.max(0, run.pts.length - 2));
  // Supply pipes drop from the ceiling to each outlet, or rise from under the floor.
  const vertical = (h) => (pack.plumbing.waterRoute === "floor" ? h : S.ceiling - h) + 300;
  for (const row of plumbRows) {
    const p = row.point;
    if (p && (p.kind === "cold_pt" || p.kind === "hot_pt")) addPipe(p.kind === "cold_pt" ? "cold" : p.feed ?? "hot", p.size, vertical(row.height ?? 0));
  }
  const hw = pack.plumbing.hotWater;
  const KINDS = ["cold", "hot", "tempered", "waste", "soil", "drain"];
  const pipeName = (it) => {
    if (it.copper) return "Copper pipe " + it.size + " mm - cylinder to tempering valve";
    const base = (pack.lines[it.kind] ?? it.kind) + (it.main ? " - main from boundary" : "");
    return it.size ? base + ", " + it.size + " mm" : base;
  };
  const pipeList = [...pipes.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.main - a.main || a.copper - b.copper || (b.size ?? 0) - (a.size ?? 0));
  for (const it of pipeList) {
    const mm = it.copper && hw ? Math.max(it.mm, hw.copperMin) : it.mm;
    const note = it.copper ? "At least 1 m of copper before the valve (G12/AS1 Figure 16)" : "Measured route plus " + Math.round(S.allowance.pipe * 100) + "% allowance";
    plumbLines.push({ group: "Pipe", item: pipeName(it), qty: up((mm / 1000) * (1 + S.allowance.pipe)), unit: "m", note });
  }
  for (const it of pipeList) if (it.bends) plumbLines.push({ group: "Fittings", item: "Bend / elbow - " + pipeName(it), qty: it.bends, unit: "ea", note: "One per change of direction on the drawing" });
  const supplyPoints = plumbRows.filter((r) => r.point && (r.point.kind === "cold_pt" || r.point.kind === "hot_pt")).length;
  plumbLines.push({ group: "Fittings", item: "Tee off the main run", qty: supplyPoints, unit: "ea", note: "One per supply point" });
  plumbLines.push({ group: "Fittings", item: "Isolating valve / tap connector", qty: supplyPoints, unit: "ea", note: "One per hot or cold point" });
  const FITTING_NOTES = {
    toby: "Usually supplied by the water supplier",
    mv: "Where the supply enters the house (G12/AS1 5.5.1)",
    tv: (hw ? "At least " + hw.valveMin + " mm; " : "") + "within 2 m of the cylinder outlet (G12/AS1 Table 4 Note 3)",
    org: "Dish top at least 150 mm below the lowest fixture's overflow (G13/AS2 3.3.2)",
    vent: "Length to suit; ends outside, clear of openings (G13/AS1 5.7)",
  };
  const pCount = new Map();
  for (const row of plumbRows) {
    if (!row.point || row.point.kind === "cold_pt" || row.point.kind === "hot_pt") continue;
    count(pCount, row.item, "ea", FITTING_NOTES[row.point.kind] ?? "");
  }
  for (const it of pCount.values()) plumbLines.push({ group: "Fittings", ...it });
  const valves = design.points.filter((p) => p.kind === "tv").length;
  if (valves) plumbLines.push({ group: "Fittings", item: "Non-return valve - tempering valve inlets", qty: 2 * valves, unit: "ea", note: "Hot and cold inlets; may be built into the valve (G12/AS1 Table 8B Note 2)" });
  // What the cylinder itself needs (G12/AS1 6.2 to 6.11).
  const cyl = design.hotWater;
  if (hw && cyl) {
    const valved = hw.supply !== "header-tank";
    plumbLines.push({ group: "Cylinder", item: hw.supplies[hw.supply].kit, qty: 1, unit: "set", note: "Valves to NZS 4608 (G12/AS1 Table 6), easy to reach (6.6.5)" });
    if (valved) {
      plumbLines.push({ group: "Cylinder", item: "Temperature/pressure relief valve", qty: 1, unit: "ea", note: "Often fitted to the cylinder; probe in the top 20% (G12/AS1 6.4.1, 6.6.5)" });
      plumbLines.push({ group: "Cylinder", item: "Copper relief valve drain, 20 mm", qty: up((cyl.reliefLength / 1000) * (1 + S.allowance.pipe)), unit: "m", note: "Continuous fall to a visible outlet; metres plus bends at most " + hw.reliefLimit + " (G12/AS1 6.7.2)" });
    }
    plumbLines.push({ group: "Cylinder", item: "Safe tray with 40 mm drain", qty: 1, unit: "ea", note: "G12/AS1 6.11.3 a and 5.2.3" });
    plumbLines.push({ group: "Cylinder", item: "Cylinder drain: isolating valve and cap", qty: 1, unit: "ea", note: "For cylinders over 45 litres (G12/AS1 6.11.3 c)" });
    plumbLines.push({ group: "Cylinder", item: "Seismic restraint: straps and 50x50 blocking", qty: 1, unit: "set", note: "Cylinders of 90 to 360 litres (G12/AS1 6.11.4, Figure 14)" });
  }

  // ---------------------------------------------------------------- carpentry materials
  const carpLines = [];
  const wallH = S.ceiling;
  const frame = { exterior: 0, interior: 0 };
  const lintels = new Map();
  const gapsSeen = [];
  let studCount = 0;
  for (const w of walls) {
    const pts = w.points;
    const segs = pts.slice(0, -1).map((p, i) => [p, pts[i + 1]]);
    if (w.closed) segs.push([pts[pts.length - 1], pts[0]]);
    for (const [a, b] of segs) {
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      const ops = (w.openings ?? []).filter((o) => {
        const t = ((o.at.x - a.x) * (b.x - a.x) + (o.at.y - a.y) * (b.y - a.y)) / (L * L);
        const off = Math.abs((o.at.x - a.x) * (b.y - a.y) - (o.at.y - a.y) * (b.x - a.x)) / L;
        return off < 5 && t >= -0.01 && t <= 1.01;
      });
      // An opening that reaches the ceiling is open plan: there is no wall there to frame
      // and no lintel. Doors and windows are holes in a framed wall.
      const gaps = ops.filter((o) => o.kind === "opening" && (o.head ?? 0) >= wallH);
      const holes = ops.filter((o) => !gaps.includes(o));
      for (const o of gaps) gapsSeen.push({ width: o.width, wall: w.id });
      const solid = L - gaps.reduce((s, o) => s + o.width, 0);
      if (solid < 300) continue;
      const openW = holes.reduce((s, o) => s + o.width, 0);
      const doorW = holes.filter((o) => o.kind !== "window").reduce((s, o) => s + o.width, 0);
      const studs = up(solid / S.studSpacing) + 1 - holes.reduce((s, o) => s + Math.floor(o.width / S.studSpacing), 0) + 4 * holes.length + 2 + 2 * gaps.length;
      studCount += studs;
      const dwangRows = Math.max(1, up(wallH / S.dwangSpacing) - 1);
      const lm = (studs * wallH + 2 * solid - doorW + dwangRows * Math.max(0, solid - openW)) / 1000;
      frame[w.category === "exterior" ? "exterior" : "interior"] += lm;
      for (const o of holes) {
        const key = o.width;
        lintels.set(key, (lintels.get(key) ?? 0) + 1);
      }
    }
  }
  const timberPrice = "framing";
  for (const k of ["exterior", "interior"]) {
    if (!frame[k]) continue;
    const lm = up(frame[k] * (1 + S.allowance.timber));
    carpLines.push({ group: "Framing", item: "Framing 90x45 SG8 H1.2 - " + k + " walls", qty: lm, unit: "m", note: "Studs at " + S.studSpacing + " c/c, top and bottom plates, dwangs at " + S.dwangSpacing + " c/c, " + Math.round(S.allowance.timber * 100) + "% allowance; about " + up(lm / 4.8) + " lengths of 4.8 m", price: timberPrice });
  }
  for (const [width, n] of [...lintels].sort((a, b) => a[0] - b[0])) {
    carpLines.push({ group: "Framing", item: "Lintel for " + width + " mm opening (size per NZS 3604 tables or engineer)", qty: n, unit: "ea", note: "Length about " + (width + 200) + " mm" });
  }

  // Linings, trims and insulation, room by room from the inside faces.
  let wallBoard = 0;
  let wetBoard = 0;
  let ceilingArea = 0;
  let skirting = 0;
  let extWallInner = 0;
  const trims = { doorSides: 0, doorLm: 0, windowLm: 0 };
  for (const r of rooms) {
    const box = inner(r);
    ceilingArea += (box.w * box.h) / 1e6;
    let area = (2 * (box.w + box.h) * wallH) / 1e6;
    let base = 2 * (box.w + box.h);
    for (const e of r.edges) {
      const len = e.axis === "h" ? box.w : box.h;
      let extArea = e.exterior ? (len * wallH) / 1e6 : 0;
      for (const { d, h } of e.doors) {
        const head = Math.min(d.head ?? 2100, wallH);
        area -= (h.w * head) / 1e6;
        extArea -= e.exterior ? (h.w * head) / 1e6 : 0;
        base -= h.w;
        trims.doorSides += 1;
        trims.doorLm += 2 * head + h.w + 150;
      }
      for (const { o, h } of e.openings) {
        area -= (h.w * Math.min(o.head ?? wallH, wallH)) / 1e6;
        base -= h.w;
      }
      for (const { w, h } of e.windows) {
        const ht = (w.head ?? 2100) - (w.sill ?? 900);
        area -= (h.w * ht) / 1e6;
        extArea -= e.exterior ? (h.w * ht) / 1e6 : 0;
        trims.windowLm += 2 * ht + 2 * h.w + 300;
      }
      extWallInner += Math.max(0, extArea);
    }
    if (r.cls === "bath") wetBoard += area;
    else wallBoard += area;
    skirting += base;
  }
  const SHEET = 2.88;
  const sheets = (m2) => up((m2 / SHEET) * (1 + S.allowance.board));
  carpLines.push({ group: "Linings", item: "GIB Standard 10 mm 2400x1200 - walls", qty: sheets(wallBoard), unit: "sheet", note: wallBoard.toFixed(1) + " m² net of openings, " + Math.round(S.allowance.board * 100) + "% allowance", price: "gib" });
  if (wetBoard) carpLines.push({ group: "Linings", item: "GIB Aqualine 10 mm 2400x1200 - wet area walls", qty: sheets(wetBoard), unit: "sheet", note: wetBoard.toFixed(1) + " m² net of openings" });
  carpLines.push({ group: "Linings", item: "GIB Standard 10 mm 2400x1200 - ceilings", qty: sheets(ceilingArea), unit: "sheet", note: ceilingArea.toFixed(1) + " m² of ceiling", price: "gib" });
  carpLines.push({ group: "Trims", item: "Skirting", qty: up((skirting / 1000) * (1 + S.allowance.trim)), unit: "m", note: "Room perimeters less door openings" });
  carpLines.push({ group: "Trims", item: "Architrave - doors", qty: up((trims.doorLm / 1000) * (1 + S.allowance.trim)), unit: "m", note: trims.doorSides + " door faces" });
  carpLines.push({ group: "Trims", item: "Architrave / reveal trim - windows", qty: up((trims.windowLm / 1000) * (1 + S.allowance.trim)), unit: "m", note: "Inside face of each window" });
  carpLines.push({ group: "Insulation", item: "Wall insulation - exterior walls (R-value per NZBC H1)", qty: up(extWallInner), unit: "m²", note: "Inside face of exterior walls, net of openings" });
  carpLines.push({ group: "Insulation", item: "Ceiling insulation (R-value per NZBC H1)", qty: up(ceilingArea), unit: "m²", note: "" });
  // Doors and windows, by type and size.
  const joinery = new Map();
  for (const d of doors) {
    const ext = d.host?.category === "exterior";
    const kind = d.doorKind ?? "hinged";
    const key = (ext ? "Exterior" : "Interior") + " door, " + kind + ", " + d.width + " wide x " + (d.head ?? 2100) + " head";
    joinery.set(key, (joinery.get(key) ?? 0) + 1);
  }
  for (const w of design.context.windows) {
    const key = "Window " + w.width + " wide x " + ((w.head ?? 2100) - (w.sill ?? 900)) + " high";
    joinery.set(key, (joinery.get(key) ?? 0) + 1);
  }
  for (const [item, qty] of [...joinery].sort()) carpLines.push({ group: "Doors and windows", item, qty, unit: "ea", note: "Joinery supplier to measure on site" });

  // Things the drawing cannot settle, for the tradesperson to confirm before ordering.
  const roomLabel = (id) => rooms.find((x) => x.id === id)?.label ?? id;
  const checks = [];
  for (const g of gapsSeen) {
    const [a, b] = String(g.wall).split("|");
    checks.push({ trade: "Carpentry", text: "Open-plan gap " + g.width + " mm between " + roomLabel(a) + " and " + roomLabel(b) + ": no wall or lintel counted. If the roof or ceiling needs support there, a beam is needed and an engineer sizes it." });
  }
  checks.push({ trade: "Carpentry", text: "Lintel sizes depend on the roof load and span: take them from NZS 3604 or the engineer's drawings." });
  checks.push({ trade: "Electrical", text: "Cable lengths are estimated along a rectangular route from the switchboard. The electrician chooses cable type, size and protection, and certifies the work." });
  const protectedCircuits = circuitRows.filter((c) => c.rcd).map((c) => c.circuit);
  if (protectedCircuits.length) {
    checks.push({ trade: "Electrical", text: "Lighting and power circuits (" + protectedCircuits.join(", ") + ") are protected by 30 mA RCDs, as AS/NZS 3000:2018 asks in New Zealand: RCDs or RCBOs at the switchboard, the electrician's choice. Splitting them over more than one RCD keeps some lights on when one trips." });
  }
  if (hw) {
    checks.push({ trade: "Plumbing", text: "Hot pipe sizes are the smallest G12/AS1 Table 4 allows for a cylinder on " + hw.supplies[hw.supply].name + ". Cold sizes (" + hw.cold.main + " mm main, " + hw.cold.branch + " mm branches) are assumed. Check both against the flows in G12/AS1 Table 3." });
    for (const r of design.hotRuns.filter((x) => x.length > hw.maxRun)) {
      checks.push({ trade: "Plumbing", text: "The hot run to the " + fxName(r.fixture) + " in " + roomLabel(r.room) + " is about " + (r.length / 1000).toFixed(1) + " m, over the " + hw.maxRun / 1000 + " m G12/AS1 Table 4 is based on: size it for flow or move the cylinder closer." });
    }
    checks.push({
      trade: "Plumbing",
      text: "Set the cylinder thermostat to 60 °C or more (G12/AS1 6.14.3). " + (hw.temperAll ? "Every fixture takes tempered water, as a cylinder with a wetback or solar heating needs (Figure 16 Note 3)." : "With a wetback or solar heating on the cylinder, every fixture takes tempered water (Figure 16 Note 3): set hotWater.temperAll."),
    });
    if (cyl && hw.supply !== "header-tank") {
      const score = cyl.reliefLength / 1000 + cyl.reliefBends;
      const over = score > hw.reliefLimit;
      checks.push({
        trade: "Plumbing",
        text: "The relief valve drains run about " + (cyl.reliefLength / 1000).toFixed(1) + " m with " + cyl.reliefBends + " bends from the cylinder in " + roomLabel(cyl.room) + " to the nearest outside wall" + (over ? ", over the " + hw.reliefLimit + " that G12/AS1 6.7.2 allows for metres plus bends: move the cylinder nearer an outside wall or discharge through a tundish." : ": metres plus bends must stay within " + hw.reliefLimit + " (G12/AS1 6.7.2)."),
      });
    }
    checks.push({ trade: "Plumbing", text: "Bury the water main at least 300 mm under gardens and paths, 600 mm under driveways (G12/AS1 7.4.2), and pressure-test the system at 1500 kPa for 15 minutes before it is covered (7.6.1)." });
  }
  const dr = design.drainage;
  if (dr) {
    const DR = pack.plumbing.drainage;
    const m = (mm) => (mm / 1000).toFixed(2) + " m";
    const WHY = {
      long: (d) => "is about " + (d.length / 1000).toFixed(1) + " m long",
      drop: () => "drops more than 1.5 m at 32 mm",
      branch: () => "joins a branch drain that has no vent of its own",
      flat: () => "joins a drain flatter than 1:60",
    };
    for (const d of design.discharges.filter((x) => x.vent)) {
      checks.push({ trade: "Drainage", text: "The " + fxName(d.fixture) + " discharge pipe in " + roomLabel(d.room) + " " + WHY[d.vent](d) + ", so it needs its own " + d.ventSize + " mm vent or an air admittance valve (G13/AS1 Table 5)." });
    }
    const c = dr.connection;
    if (!c) {
      checks.push({ trade: "Drainage", text: "Depths assume level ground and " + DR.cover + " mm of cover at the head. At 1:" + dr.fall + " the drain reaches the boundary " + m(dr.boundaryDepth) + " deep: check the council connection is at least that deep before setting levels, lay the drain steeper where it allows (G13/AS2 3.5.2), and give its depth as drainage.connectionDepth." });
    } else if (c.tooShallow) {
      checks.push({ trade: "Drainage", text: "The council connection at " + m(c.depth) + " is too shallow for a drain that starts under " + DR.cover + " mm of cover: at 1:" + dr.fall + " it arrives " + m(dr.boundaryDepth) + " deep. Less cover needs a granular surround or a concrete cap (G13/AS2 Figure 7); otherwise the connection or the house levels need to change." });
    } else {
      checks.push({ trade: "Drainage", text: "Laid at 1:" + dr.fall + ", the steepest even fall that reaches the council connection at " + m(c.depth) + " from " + DR.cover + " mm of cover at the head (G13/AS2 3.5). Depths assume level ground." + (c.extraDrop > 10 ? " Even at 1:20 the drain arrives " + m(c.reached) + " deep: take it down the last " + m(c.extraDrop) + " at the boundary access point." : "") });
    }
    if (dr.fall >= 80) checks.push({ trade: "Drainage", text: "At 1:" + dr.fall + " the drain needs a verified levelling device, such as a laser level, when it is laid (G13/AS2 5.2.2)." });
    if (DR.cover < 500) checks.push({ trade: "Drainage", text: "With " + DR.cover + " mm of cover the drain needs a full granular surround (over 375 mm of cover) or a 75 mm concrete cap (over 125 mm) (G13/AS2 Figure 7)." });
    // How far the trench stays from the foundation (G13/AS2 5.6.1, Figure 8).
    const V = DR.foundationDepth != null ? Math.max(0, dr.trenchBottom - DR.foundationDepth) : null;
    const where = "The trench edge is about " + m(dr.trenchEdge) + " from the outside walls and its bottom about " + m(dr.trenchBottom) + " deep by the house";
    if (V === null) {
      const short = Math.max(0, dr.trenchBottom - dr.trenchEdge);
      const long = Math.max(0, dr.trenchBottom - dr.trenchEdge / 3);
      checks.push({ trade: "Drainage", text: where + ". The foundation's underside needs to be at least " + m(short) + " deep for a trench open up to 48 hours, " + m(long) + " if open longer (G13/AS2 5.6.1, Figure 8). Check the foundation drawings, or give drainage.foundationDepth." });
    } else {
      const ok48 = dr.trenchEdge >= V;
      const okLong = dr.trenchEdge >= 3 * V;
      checks.push({ trade: "Drainage", text: where + ", " + m(V) + " below the foundation's underside. " + (okLong ? "That is clear of the foundation however long the trench stays open" : ok48 ? "That is clear for a trench open up to 48 hours; open longer it needs " + m(3 * V) + ": close it within 48 hours or move the drain out (drainage.offset)" : "It needs at least " + m(V) + ", " + m(3 * V) + " if open over 48 hours: move the drain out (drainage.offset)") + " (G13/AS2 5.6.1, Figure 8)." });
    }
    if (!dr.overflowGully) checks.push({ trade: "Drainage", text: "There is no gully trap on the drain: the house needs an overflow relief gully (G13/AS2 3.3.2)." });
  }
  checks.push({ trade: "Plumbing", text: "Sizes, falls and vents follow the tables in NZBC G12/AS1 and G13/AS1-AS2. The certifying plumber and drainlayer confirm them, and the work needs building consent." });
  checks.push({ trade: "All", text: "Every position is measured from the drawing. Confirm on site against the finished framing before cutting or drilling." });

  return {
    pack: { id: pack.id, name: pack.name, sources: pack.sources, currency: pack.takeoff.currency, prices: pack.takeoff.prices },
    // job: the settings the job gave (settings.js), so the schedules say what they assume.
    settings: { ceiling: S.ceiling, studSpacing: S.studSpacing, dwangSpacing: S.dwangSpacing, allowance: S.allowance, heights: H, job: pack.settings ?? null },
    setout: {
      electrical: elecRows.map(({ point, roomIndex, ...row }) => row),
      plumbing: plumbRows.map(({ point, roomIndex, ...row }) => row),
    },
    circuits: circuitRows,
    materials: { electrical: elecLines, plumbing: plumbLines, carpentry: carpLines },
    checks,
    floorArea: ceilingArea,
  };
}

