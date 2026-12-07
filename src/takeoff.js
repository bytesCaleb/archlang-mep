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
  function wallRow(r, p) {
    const e = nearestEdge(r, p);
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
  const plumbRows = [];
  for (const p of design.points.filter((x) => x.trade === "plumbing")) {
    const loc = locate(p.p);
    const r = loc.room;
    let height = null;
    let item = pack.symbols[p.kind] ?? p.kind;
    if (p.kind === "cold_pt" || p.kind === "hot_pt") {
      height = S.plumbing.supply[p.fixture] ?? 500;
      item += " - " + fxName(p.fixture);
    } else if (p.kind === "floordrain" || p.kind === "hwc") height = "floor";
    else height = "ground";
    let where;
    if (!r) where = outsideRow(loc.face, "Site");
    else if (height === "floor") where = planRow(r, p.p, "Floor");
    else where = wallRow(r, p.p);
    plumbRows.push({ room: r ? r.label : "Outside", roomIndex: r ? roomOrder.get(r.id) : 99, item, circuit: null, ...where, height, point: p, at: p.p });
  }
  // Waste outlets, one per draining fixture.
  for (const fx of design.fixtures) {
    if (fx.category === "floor_drain") continue;
    const r = rooms.find((x) => x.id === fx.room);
    const h = S.plumbing.waste[fx.category] ?? 400;
    const name = (fx.drain === "soil" ? pack.lines.soil : pack.lines.waste) + " - " + fxName(fx.category);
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
    circuitRows.push({ circuit: name, name: pack.circuits.names[name], points: rows.length, metres, size });
  }
  for (const [size, metres] of [...cableBySize].sort((a, b) => a[0] - b[0])) {
    elecLines.push({ group: "Cable", item: "Cable " + size + " mm² (type and size by electrician)", qty: metres, unit: "m", note: "Route length from the switchboard, plus drops and " + Math.round(S.allowance.cable * 100) + "% allowance" });
  }

  // ---------------------------------------------------------------- plumbing materials
  const plumbLines = [];
  const pipe = new Map();
  const bends = new Map();
  const addPipe = (key, mm) => pipe.set(key, (pipe.get(key) ?? 0) + mm);
  for (const run of design.runs.filter((x) => x.trade === "plumbing")) {
    const key = run.kind === "cold" && run.main ? "cold-main" : run.kind;
    addPipe(key, polyLen(run.pts));
    bends.set(key, (bends.get(key) ?? 0) + Math.max(0, run.pts.length - 2));
  }
  // Rises from under the floor to each outlet.
  for (const row of plumbRows) {
    if (!row.point) continue;
    if (row.point.kind === "cold_pt") addPipe("cold", (row.height ?? 0) + 300);
    if (row.point.kind === "hot_pt") addPipe("hot", (row.height ?? 0) + 300);
  }
  const PIPE_NAMES = {
    "cold-main": pack.lines.cold + " - main from boundary (20 mm assumed)",
    cold: pack.lines.cold + " (16 mm assumed)",
    hot: pack.lines.hot + " (16 mm assumed)",
    waste: pack.lines.waste,
    soil: pack.lines.soil,
    drain: pack.lines.drain,
  };
  for (const key of ["cold-main", "cold", "hot", "waste", "soil", "drain"]) {
    if (!pipe.has(key)) continue;
    plumbLines.push({ group: "Pipe", item: PIPE_NAMES[key], qty: up((pipe.get(key) / 1000) * (1 + S.allowance.pipe)), unit: "m", note: "Measured route plus " + Math.round(S.allowance.pipe * 100) + "% allowance" });
  }
  for (const key of ["cold-main", "cold", "hot", "waste", "soil", "drain"]) {
    if (bends.get(key)) plumbLines.push({ group: "Fittings", item: "Bend / elbow - " + PIPE_NAMES[key], qty: bends.get(key), unit: "ea", note: "One per change of direction on the drawing" });
  }
  const supplyPoints = plumbRows.filter((r) => r.point && (r.point.kind === "cold_pt" || r.point.kind === "hot_pt")).length;
  plumbLines.push({ group: "Fittings", item: "Tee off the main run", qty: supplyPoints, unit: "ea", note: "One per supply point" });
  plumbLines.push({ group: "Fittings", item: "Isolating valve / tap connector", qty: supplyPoints, unit: "ea", note: "One per hot or cold point" });
  const pCount = new Map();
  for (const row of plumbRows) {
    if (!row.point || row.point.kind === "cold_pt" || row.point.kind === "hot_pt") continue;
    count(pCount, pack.symbols[row.point.kind] ?? row.point.kind, "ea");
  }
  for (const it of pCount.values()) plumbLines.push({ group: "Fittings", ...it, note: it.item === pack.symbols.toby ? "Usually supplied by the water supplier" : "" });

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
  checks.push({ trade: "Plumbing", text: "Pipe sizes (20 mm main, 16 mm branches) are assumptions. Falls, venting and drain sizes are set by the plumber and drainlayer and need consent." });
  checks.push({ trade: "All", text: "Every position is measured from the drawing. Confirm on site against the finished framing before cutting or drilling." });

  return {
    pack: { id: pack.id, name: pack.name, sources: pack.sources, currency: pack.takeoff.currency, prices: pack.takeoff.prices },
    settings: { ceiling: S.ceiling, studSpacing: S.studSpacing, dwangSpacing: S.dwangSpacing, allowance: S.allowance, heights: H },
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

