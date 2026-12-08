// ArchLang elements for a preliminary services (electrical + plumbing) layer.
//
//   mep <kind> at (x,y) [rot <deg>] [tag "<text>"]          a symbol
//   mepline <kind> [label "<text>"] { (x,y) (x,y) ... }      a run (switching, pipe, drain)
//   mepnote at (x,y) [bold] [color "<hex>"] [symbol "<kind>"] [run "<kind>"] "<text>"
//   mepid at (x,y) from (x,y) [color "<hex>"] "<id>"       a setting-out number with a leader
//
// Symbols are drawn at a readable sheet size derived from the drawing's own pens, the
// way ArchLang draws its fixtures, so they stay legible at any scale.
//
// Every element keeps ArchLang's contract for plugins: parse, resolve and render are pure,
// bounds() and measures() report every coordinate for the range checks, drawCost() bounds
// the drawing, and transform() carries the element into a placed component.
import { registerElement } from "@chanmeng666/archlang";

export const COLORS = {
  light: "#b45309",
  power: "#0f766e",
  data: "#475569",
  smoke: "#dc2626",
  hvac: "#0369a1",
  board: "#111827",
  cold: "#2563eb",
  hot: "#dc2626",
  tempered: "#ea580c",
  waste: "#92400e",
  drain: "#78350f",
  ink: "#1f2937",
  muted: "#6b7280",
};

// Every symbol kind has a glyph in drawSymbol and a legend name.
export const SYMBOLS = {
  light: { color: COLORS.light, name: "Ceiling light" },
  downlight: { color: COLORS.light, name: "LED downlight" },
  extlight: { color: COLORS.light, name: "Exterior wall light" },
  switch: { color: COLORS.light, name: "Light switch" },
  switch2: { color: COLORS.light, name: "Two-way light switch" },
  fan: { color: COLORS.hvac, name: "Extractor fan / rangehood" },
  outlet: { color: COLORS.power, name: "Double power point" },
  dedicated: { color: COLORS.power, name: "Dedicated point / isolator" },
  data: { color: COLORS.data, name: "TV / data point" },
  smoke: { color: COLORS.smoke, name: "Smoke alarm (photoelectric)" },
  heatpump: { color: COLORS.hvac, name: "Heat pump, indoor unit" },
  heatpump_out: { color: COLORS.hvac, name: "Heat pump, outdoor unit" },
  board: { color: COLORS.board, name: "Switchboard" },
  meter: { color: COLORS.board, name: "Meter box (exterior)" },
  hwc: { color: COLORS.hot, name: "Hot water cylinder" },
  tv: { color: COLORS.tempered, name: "Tempering valve" },
  toby: { color: COLORS.cold, name: "Water toby / meter at boundary" },
  mv: { color: COLORS.cold, name: "Main isolating valve" },
  cold_pt: { color: COLORS.cold, name: "Cold water point" },
  hot_pt: { color: COLORS.hot, name: "Hot water point" },
  waste_pt: { color: COLORS.waste, name: "Waste outlet" },
  gully: { color: COLORS.drain, name: "Gully trap" },
  org: { color: COLORS.drain, name: "Overflow relief gully" },
  floordrain: { color: COLORS.drain, name: "Floor waste" },
  io: { color: COLORS.drain, name: "Inspection opening" },
  vent: { color: COLORS.drain, name: "Vent pipe, size in mm beside it" },
  sewer: { color: COLORS.drain, name: "Sewer connection at boundary" },
};

export const LINES = {
  switching: { color: COLORS.light, dash: [3, 2], weight: 0.9, name: "Switching link" },
  cold: { color: COLORS.cold, weight: 1.6, name: "Cold water supply" },
  hot: { color: COLORS.hot, weight: 1.6, name: "Hot water supply" },
  tempered: { color: COLORS.tempered, dash: [7, 1.5], weight: 1.6, name: "Tempered hot water (50 °C max)" },
  waste: { color: COLORS.waste, dash: [4, 2], weight: 1.4, name: "Waste pipe (40/50)" },
  soil: { color: COLORS.drain, dash: [6, 2], weight: 2.2, name: "WC soil pipe (100)" },
  drain: { color: COLORS.drain, dash: [8, 3], weight: 2.6, name: "Sanitary drain (100)" },
  refrig: { color: COLORS.hvac, dash: [2, 2], weight: 0.9, name: "Heat pump pipe run" },
};

const rad = (deg) => (deg * Math.PI) / 180;

function rotPt(c, p, deg) {
  const a = rad(deg);
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  return { x: c.x + p.x * cs - p.y * sn, y: c.y + p.x * sn + p.y * cs };
}

/** A symbol's rotation after a component's frame: follow the side that faces into the room. */
function turnedRot(t, at, rot) {
  const face = rotPt(at, { x: 0, y: 1000 }, rot);
  const a = t.point(at);
  const b = t.point(face);
  const deg = (Math.atan2(-(b.x - a.x), b.y - a.y) * 180) / Math.PI;
  return Math.round((((deg % 360) + 360) % 360) * 1e6) / 1e6;
}

/** Base symbol unit in model millimetres: a fixed share of the room-name font. */
export function unit(sizes) {
  return sizes.roomFont * 0.85;
}

function node(layerName, prim, paint, layer = "annotations") {
  return { layer, layerName, prim, paint };
}

function text(layerName, at, value, size, color, opts = {}) {
  const prim = { t: "text", at, value, size, anchor: opts.anchor ?? "middle", baseline: "central" };
  if (opts.weight) prim.weight = opts.weight;
  return node(layerName, prim, { fill: color, stroke: "none" });
}

function layerFor(kind) {
  if (["light", "downlight", "extlight", "switch", "switch2"].includes(kind)) return "E-LITE";
  if (["outlet", "dedicated", "board", "meter"].includes(kind)) return "E-POWR";
  if (kind === "data") return "E-COMM";
  if (kind === "smoke") return "E-FIRE";
  if (["fan", "heatpump", "heatpump_out"].includes(kind)) return "M-HVAC";
  if (["gully", "org", "floordrain", "io", "vent", "sewer"].includes(kind)) return "P-SANR";
  return "P-DOMW";
}

/** Draw one symbol centred on at; rot turns its local +y, the side that faces into the room.
 *  glyph replaces the letters drawn inside the symbol (a rule pack's own abbreviation). */
export function drawSymbol(kind, at, rot, tag, sizes, glyph) {
  const u = unit(sizes);
  const pen = sizes.thin * 1.3;
  const color = SYMBOLS[kind]?.color ?? COLORS.ink;
  const L = layerFor(kind);
  const out = [];
  const stroke = (prim) => out.push(node(L, prim, { fill: "none", stroke: color, width: pen }));
  const fill = (prim, f = color) => out.push(node(L, prim, { fill: f, stroke: color, width: pen }));
  const poly = (pts) => pts.map((p) => rotPt(at, p, rot));
  const centred = (value, scale, c = color) => out.push(text(L, at, glyph ?? value, u * scale, c, { weight: 700 }));
  const rect = (w, h) => poly([{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }]);

  switch (kind) {
    case "light": {
      const r = u * 0.75;
      stroke({ t: "circle", center: at, r });
      const d = r * 0.707;
      stroke({ t: "line", a: { x: at.x - d, y: at.y - d }, b: { x: at.x + d, y: at.y + d } });
      stroke({ t: "line", a: { x: at.x - d, y: at.y + d }, b: { x: at.x + d, y: at.y - d } });
      break;
    }
    case "downlight":
      stroke({ t: "circle", center: at, r: u * 0.45 });
      fill({ t: "circle", center: at, r: u * 0.16 });
      break;
    case "extlight": {
      const r = u * 0.6;
      fill({ t: "polygon", pts: poly([{ x: -r, y: -r * 0.35 }, { x: r, y: -r * 0.35 }, { x: r, y: 0 }, { x: -r, y: 0 }]) });
      const c = rotPt(at, { x: 0, y: r * 0.55 }, rot);
      stroke({ t: "circle", center: c, r: r * 0.5 });
      break;
    }
    case "switch":
    case "switch2": {
      fill({ t: "circle", center: at, r: u * 0.2 });
      const arms = kind === "switch2" ? [1, -1] : [1];
      for (const s of arms) {
        const tip = rotPt(at, { x: s * u * 0.55, y: u * 0.55 }, rot);
        stroke({ t: "line", a: at, b: tip });
        stroke({ t: "line", a: tip, b: rotPt(at, { x: s * u * 0.78, y: u * 0.36 }, rot) });
      }
      break;
    }
    case "fan":
      stroke({ t: "polygon", pts: rect(u * 1.2, u * 1.2) });
      stroke({ t: "circle", center: at, r: u * 0.45 });
      centred("F", 0.45);
      break;
    case "outlet":
    case "dedicated": {
      // A half disc on the wall face, flat side against the wall.
      const r = u * 0.5;
      const back = -r * 0.2;
      const pts = [];
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI - (i / 12) * Math.PI;
        pts.push({ x: r * Math.cos(a), y: back + r * Math.sin(a) });
      }
      if (kind === "dedicated") fill({ t: "polygon", pts: poly(pts) });
      else {
        stroke({ t: "polygon", pts: poly(pts) });
        for (const dx of [-r * 0.32, r * 0.32]) {
          stroke({ t: "line", a: rotPt(at, { x: dx, y: back + r * 0.18 }, rot), b: rotPt(at, { x: dx, y: back + r * 0.62 }, rot) });
        }
      }
      break;
    }
    case "data": {
      const r = u * 0.5;
      stroke({ t: "polygon", pts: poly([{ x: -r, y: -r * 0.2 }, { x: r, y: -r * 0.2 }, { x: 0, y: r * 0.9 }]) });
      break;
    }
    case "smoke":
      stroke({ t: "circle", center: at, r: u * 0.62 });
      centred("S", 0.6);
      break;
    case "heatpump":
      stroke({ t: "polygon", pts: rect(u * 3.2, u * 0.8) });
      centred("HP", 0.5);
      break;
    case "heatpump_out":
      stroke({ t: "polygon", pts: rect(u * 2.4, u * 1.2) });
      centred("HP", 0.5);
      break;
    case "board":
      fill({ t: "polygon", pts: rect(u * 1.6, u * 0.6) });
      centred("SB", 0.42, "#ffffff");
      break;
    case "meter":
      fill({ t: "polygon", pts: rect(u * 1.6, u * 0.6) }, "#ffffff");
      centred("MB", 0.42);
      break;
    case "hwc":
      fill({ t: "circle", center: at, r: u * 1.1 }, "#ffffff");
      centred("HWC", 0.45);
      break;
    case "tv":
      fill({ t: "polygon", pts: rect(u * 1.3, u * 0.8) }, "#ffffff");
      centred("TV", 0.42);
      break;
    case "toby":
      stroke({ t: "polygon", pts: rect(u * 1.1, u * 1.1) });
      centred("T", 0.55);
      break;
    case "mv": {
      // Two triangles point to point along the pipe.
      const w = u * 0.32;
      const h = u * 0.42;
      fill({ t: "polygon", pts: poly([{ x: -w, y: -h }, { x: w, y: -h }, { x: 0, y: 0 }]) }, "#ffffff");
      fill({ t: "polygon", pts: poly([{ x: -w, y: h }, { x: w, y: h }, { x: 0, y: 0 }]) }, "#ffffff");
      break;
    }
    case "cold_pt":
    case "hot_pt":
      fill({ t: "circle", center: at, r: u * 0.24 });
      break;
    case "waste_pt":
      fill({ t: "circle", center: at, r: u * 0.28 }, "#ffffff");
      break;
    case "gully":
      stroke({ t: "circle", center: at, r: u * 0.62 });
      centred("GT", 0.45);
      break;
    case "org":
      fill({ t: "circle", center: at, r: u * 0.8 }, "#ffffff");
      centred("ORG", 0.38);
      break;
    case "floordrain": {
      const r = u * 0.45;
      stroke({ t: "circle", center: at, r });
      for (const k of [-0.5, 0, 0.5]) {
        const half = r * Math.sqrt(1 - k * k);
        stroke({ t: "line", a: { x: at.x - half, y: at.y + k * r }, b: { x: at.x + half, y: at.y + k * r } });
      }
      break;
    }
    case "io":
      fill({ t: "polygon", pts: rect(u * 0.6, u * 0.6) });
      break;
    case "vent":
      stroke({ t: "circle", center: at, r: u * 0.45 });
      centred("V", 0.45);
      break;
    case "sewer":
      stroke({ t: "circle", center: at, r: u * 0.62 });
      fill({ t: "circle", center: at, r: u * 0.25 });
      break;
    default:
      stroke({ t: "circle", center: at, r: u * 0.4 });
  }
  if (tag) {
    const p = rotPt(at, { x: 0, y: u * 1.15 }, rot);
    out.push(text(L, p, tag, u * 0.46, color, { weight: 600 }));
  }
  return out;
}

export function drawLine(kind, pts, labelText, sizes) {
  const spec = LINES[kind] ?? { color: COLORS.ink, weight: 1 };
  const pen = sizes.thin * spec.weight;
  const dash = spec.dash ? [spec.dash[0] * sizes.thin * 3, spec.dash[1] * sizes.thin * 3] : undefined;
  const L = kind === "switching" ? "E-LITE" : kind === "refrig" ? "M-HVAC" : ["waste", "soil", "drain"].includes(kind) ? "P-SANR" : "P-DOMW";
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const paint = { fill: "none", stroke: spec.color, width: pen };
    if (dash) paint.dash = dash;
    out.push(node(L, { t: "line", a: pts[i], b: pts[i + 1] }, paint));
  }
  if (labelText && pts.length >= 2) {
    let best = 0;
    let bestLen = -1;
    for (let i = 0; i + 1 < pts.length; i++) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (len > bestLen) {
        bestLen = len;
        best = i;
      }
    }
    const a = pts[best];
    const b = pts[best + 1];
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    const u = unit(sizes);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const at = horizontal ? { x: mid.x, y: mid.y - u * 0.55 } : { x: mid.x + u * 0.4, y: mid.y };
    out.push(text(L, at, labelText, u * 0.5, spec.color, { anchor: horizontal ? "middle" : "start", weight: 600 }));
  }
  return out;
}

function parseClauses(ctx, allowed) {
  const got = {};
  for (;;) {
    const word = allowed.find((w) => ctx.isKeyword(w));
    if (!word) break;
    ctx.next();
    if (word === "rot") got.rot = ctx.parseExpr();
    else if (word === "bold") got.bold = true;
    else got[word] = ctx.eatString();
  }
  return got;
}

export function servicesPlugins() {
  const mep = registerElement({
    kind: "mep",
    keyword: "mep",
    doc: "A services symbol: light, switch, power point, smoke alarm, water point, gully trap.",
    parse(ctx) {
      const kw = ctx.eatKeyword("mep");
      const id = ctx.parseIdOpt();
      const sym = ctx.eatIdent();
      if (!SYMBOLS[sym.value]) ctx.fail("Unknown services symbol " + JSON.stringify(sym.value), sym);
      ctx.eatKeyword("at");
      const at = ctx.parsePoint();
      const c = parseClauses(ctx, ["rot", "tag", "label"]);
      return { kind: "mep", id, symbol: sym.value, at, rot: c.rot, tag: c.tag, label: c.label, line: kw.line, span: ctx.spanFrom(kw.start) };
    },
    idPrefix: (n) => n.symbol ?? "mep",
    resolve(n, ctx) {
      return { kind: "mep", id: ctx.id, symbol: n.symbol, at: ctx.evalPt(n.at), rot: n.rot ? ctx.evaluate(n.rot) : 0, tag: n.tag, label: n.label, span: n.span };
    },
    bounds: (r) => [
      { x: r.at.x - 400, y: r.at.y - 400 },
      { x: r.at.x + 400, y: r.at.y + 400 },
    ],
    measures: (r) => [r.at.x, r.at.y, r.rot],
    drawCost: () => 40,
    render: (r, ctx) => drawSymbol(r.symbol, r.at, r.rot, r.tag, ctx.sizes, r.label),
    transform: (el, t) => ({ ...el, id: t.id, at: t.point(el.at), rot: turnedRot(t, el.at, el.rot) }),
  });

  const mepline = registerElement({
    kind: "mepline",
    keyword: "mepline",
    doc: "A services run: switching link, hot or cold supply, waste, soil or drain.",
    parse(ctx) {
      const kw = ctx.eatKeyword("mepline");
      const id = ctx.parseIdOpt();
      const run = ctx.eatIdent();
      if (!LINES[run.value]) ctx.fail("Unknown services run " + JSON.stringify(run.value), run);
      const c = parseClauses(ctx, ["label"]);
      ctx.eat("lcurly");
      const points = [];
      while (!ctx.isType("rcurly") && !ctx.isType("eof")) points.push(ctx.parsePoint());
      ctx.eat("rcurly");
      if (points.length < 2) ctx.fail("A services run needs at least two points", kw);
      return { kind: "mepline", id, run: run.value, label: c.label, points, line: kw.line, span: ctx.spanFrom(kw.start) };
    },
    idPrefix: (n) => n.run ?? "mepline",
    resolve(n, ctx) {
      return { kind: "mepline", id: ctx.id, run: n.run, label: n.label, points: n.points.map((p) => ctx.evalPt(p)), span: n.span };
    },
    bounds: (r) => r.points.map((p) => ({ ...p })),
    measures: () => [],
    drawCost: (r) => 4 * r.points.length + 8,
    render: (r, ctx) => drawLine(r.run, r.points, r.label, ctx.sizes),
    transform: (el, t) => ({ ...el, id: t.id, points: el.points.map((p) => t.point(p)) }),
  });

  const mepnote = registerElement({
    kind: "mepnote",
    keyword: "mepnote",
    doc: "One line of services sheet text: a legend entry, a schedule row or a note.",
    parse(ctx) {
      const kw = ctx.eatKeyword("mepnote");
      const id = ctx.parseIdOpt();
      ctx.eatKeyword("at");
      const at = ctx.parsePoint();
      const c = parseClauses(ctx, ["bold", "color", "symbol", "run", "label"]);
      const value = ctx.eatString();
      return { kind: "mepnote", id, at, value, bold: !!c.bold, color: c.color, symbol: c.symbol, run: c.run, label: c.label, line: kw.line, span: ctx.spanFrom(kw.start) };
    },
    idPrefix: () => "mepnote",
    resolve(n, ctx) {
      return { kind: "mepnote", id: ctx.id, at: ctx.evalPt(n.at), value: n.value, bold: n.bold, color: n.color, symbol: n.symbol, run: n.run, label: n.label, span: n.span };
    },
    bounds: (r) => [
      { x: r.at.x - 400, y: r.at.y - 250 },
      { x: r.at.x + 100 * r.value.length + 1400, y: r.at.y + 250 },
    ],
    measures: (r) => [r.at.x, r.at.y],
    drawCost: () => 40,
    // Text stays upright and reads left to right in any frame; only its anchor moves.
    transform: (el, t) => ({ ...el, id: t.id, at: t.point(el.at) }),
    render(r, ctx) {
      const u = unit(ctx.sizes);
      const out = [];
      let x = r.at.x;
      if (r.symbol) {
        out.push(...drawSymbol(r.symbol, r.at, 0, undefined, ctx.sizes, r.label));
        x += u * 2.2;
      } else if (r.run) {
        out.push(...drawLine(r.run, [{ x: r.at.x - u * 0.9, y: r.at.y }, { x: r.at.x + u * 0.9, y: r.at.y }], undefined, ctx.sizes));
        x += u * 2.2;
      }
      out.push(text("A-ANNO-TEXT", { x, y: r.at.y }, r.value, u * (r.bold ? 0.8 : 0.66), r.color ?? COLORS.ink, { anchor: "start", weight: r.bold ? 700 : 400 }));
      return out;
    },
  });

  // A setting-out number in a small white box, joined to its symbol by a thin leader, so
  // the schedule rows can be found on the drawing.
  const mepid = registerElement({
    kind: "mepid",
    keyword: "mepid",
    doc: "A setting-out number beside a services symbol.",
    parse(ctx) {
      const kw = ctx.eatKeyword("mepid");
      const id = ctx.parseIdOpt();
      ctx.eatKeyword("at");
      const at = ctx.parsePoint();
      ctx.eatKeyword("from");
      const from = ctx.parsePoint();
      const c = parseClauses(ctx, ["color"]);
      const value = ctx.eatString();
      return { kind: "mepid", id, at, from, value, color: c.color, line: kw.line, span: ctx.spanFrom(kw.start) };
    },
    idPrefix: () => "mepid",
    resolve(n, ctx) {
      return { kind: "mepid", id: ctx.id, at: ctx.evalPt(n.at), from: ctx.evalPt(n.from), value: n.value, color: n.color, span: n.span };
    },
    bounds: (r) => [
      { x: Math.min(r.at.x, r.from.x) - 300, y: Math.min(r.at.y, r.from.y) - 200 },
      { x: Math.max(r.at.x, r.from.x) + 300, y: Math.max(r.at.y, r.from.y) + 200 },
    ],
    measures: (r) => [r.at.x, r.at.y, r.from.x, r.from.y],
    drawCost: () => 12,
    transform: (el, t) => ({ ...el, id: t.id, at: t.point(el.at), from: t.point(el.from) }),
    render(r, ctx) {
      const { w, h } = idBox(ctx.sizes, r.value);
      const color = r.color ?? COLORS.ink;
      const pen = ctx.sizes.thin;
      const out = [];
      // Leader from the symbol's edge to the box's edge.
      const dx = r.at.x - r.from.x;
      const dy = r.at.y - r.from.y;
      const d = Math.hypot(dx, dy);
      if (d > 1) {
        const ux = dx / d;
        const uy = dy / d;
        const tBox = Math.min(Math.abs(ux) > 1e-6 ? w / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? h / 2 / Math.abs(uy) : Infinity);
        const start = unit(ctx.sizes) * 0.5;
        if (d - tBox > start + 10) {
          out.push(node("A-ANNO-SETOUT", { t: "line", a: { x: r.from.x + ux * start, y: r.from.y + uy * start }, b: { x: r.at.x - ux * tBox, y: r.at.y - uy * tBox } }, { fill: "none", stroke: color, width: pen * 0.8 }));
        }
      }
      const box = [
        { x: r.at.x - w / 2, y: r.at.y - h / 2 },
        { x: r.at.x + w / 2, y: r.at.y - h / 2 },
        { x: r.at.x + w / 2, y: r.at.y + h / 2 },
        { x: r.at.x - w / 2, y: r.at.y + h / 2 },
      ];
      out.push(node("A-ANNO-SETOUT", { t: "polygon", pts: box }, { fill: "#ffffff", stroke: color, width: pen * 0.8 }));
      out.push(text("A-ANNO-SETOUT", r.at, r.value, idBox(ctx.sizes, r.value).font, color, { weight: 700 }));
      return out;
    },
  });

  return [mep, mepline, mepnote, mepid];
}

/** Size of a setting-out number's box, in model millimetres. */
export function idBox(sizes, value) {
  const u = unit(sizes);
  // About 2.4 mm on the sheet, the smallest text that reads on a printed site drawing.
  const font = u * 0.8;
  return { w: font * 0.62 * value.length + font * 0.6, h: font * 1.35, font };
}

