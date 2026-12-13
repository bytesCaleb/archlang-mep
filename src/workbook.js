// The setting-out schedules and material take-off as an Excel workbook: a summary, one
// schedule per trade that sets out points, and one materials sheet per trade with unit
// prices to fill in. Formulas carry their results, so totals show in previews that do not
// recalculate (Quick Look, phone mail apps).
import { Workbook, ref } from "./xlsx.js";

const C = {
  head: "#E8ECEF",
  group: "#F6F7F8",
  input: "#FFF4CC",
  inputLine: "#E2C766",
  muted: "#6B7280",
  soft: "#555555",
  dark: "#374151",
  link: "#1D4ED8",
  warn: "#9A3412",
  tick: "#9CA3AF",
  roomRule: "#C7CDD3",
  ink: "#000000",
};
const MID = { v: "center" };
const S = {
  title: { font: { bold: true, size: 14 }, align: MID },
  subtitle: { font: { color: C.soft }, align: MID },
  h2: { font: { bold: true, size: 11 }, align: MID },
  head: { font: { bold: true }, fill: C.head, border: { bottom: C.ink }, align: { v: "center", wrap: true } },
  headR: { font: { bold: true }, fill: C.head, border: { bottom: C.ink }, align: { v: "center", wrap: true, h: "right" } },
  cell: { align: MID },
  wrap: { align: { v: "center", wrap: true } },
  muted: { font: { color: C.muted }, align: { v: "center", wrap: true } },
  source: { font: { color: C.muted }, align: MID },
  label: { font: { color: C.soft }, align: MID },
  num: { numFmt: "#,##0", align: MID },
  dec: { numFmt: "0.0", align: MID },
  numText: { font: { color: C.dark }, align: { v: "center", h: "right" } },
  ident: { font: { bold: true }, align: MID },
  // Zero shows blank, so an unpriced line reads empty.
  money: { numFmt: '$#,##0.00;-$#,##0.00;""', align: MID },
  moneyIn: { numFmt: "$#,##0.00", fill: C.input, border: { all: C.inputLine }, align: MID },
  byOthers: { font: { color: C.muted, italic: true }, align: { v: "center", h: "right" } },
  totalLabel: { font: { bold: true }, border: { top: C.ink }, align: MID },
  totalMoney: { font: { bold: true }, numFmt: "$#,##0.00", border: { top: C.ink }, align: MID },
  totalBlank: { border: { top: C.ink }, align: MID },
  tick: { border: { all: C.tick }, align: MID },
  group: { font: { bold: true }, fill: C.group, align: MID },
  link: { font: { color: C.link, underline: true }, align: MID },
  warn: { font: { color: C.warn }, align: { v: "top", wrap: true } },
  checkTrade: { font: { bold: true }, align: { v: "top" } },
};

const HEIGHT_NAMES = {
  switch: "Light switch",
  outlet: "Power point",
  bench: "Bench power point",
  bathOutlet: "Bathroom power point",
  outdoorOutlet: "Outdoor power point",
  data: "TV / data",
  oven: "Oven isolator",
  fridge: "Fridge point",
  dishwasher: "Dishwasher point",
  towelRail: "Towel rail isolator",
  washer: "Washing machine point",
  heatPump: "Heat pump isolator",
  rangehood: "Rangehood point",
  waterHeater: "Water heater isolator",
  board: "Switchboard (centre)",
  meter: "Meter box (centre)",
  heatpumpIndoor: "Heat pump indoor unit",
  extlight: "Exterior wall light",
};

const round2 = (n) => Math.round(n * 100) / 100;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The workbook as .xlsx bytes.
 * @param takeoff buildTakeoff()'s result
 * @param info { project, generated } for the headings
 */
export function takeoffWorkbook(takeoff, { project = "Plan", generated = "" } = {}) {
  const book = new Workbook({ title: project + " - setting-out and materials" });
  const currency = takeoff.pack.currency;
  const priceOf = (item) => takeoff.pack.prices.find((p) => item === p.item || item.startsWith(p.item + " -")) ?? null;
  // In a footer "&" starts a code, so the project's own ampersands are doubled.
  const footer = "&L&8" + project.replace(/&/g, "&&") + "&C&8&A&R&8Page &P of &N";
  const printAs = (sheet, landscape, headerRow) => {
    sheet.print.landscape = landscape;
    sheet.print.fitWidth = true;
    sheet.print.footer = footer;
    if (headerRow !== undefined) sheet.print.repeatRows = [headerRow, headerRow];
  };

  const summary = book.addSheet("Summary");

  // ---------------------------------------------------------------- setting-out schedules
  function setoutSheet(name, rows, withCircuit, drawing) {
    const ws = book.addSheet(name);
    ws.set(0, 0, name, S.title);
    const cols = ["No.", "Room", "Item", ...(withCircuit ? ["Circuit"] : []), "Surface", "Measure from", "Along (mm)", "Out (mm)", "Height (mm)", "Done"];
    const widths = [6, 16, 40, ...(withCircuit ? [8] : []), 18, 30, 11, 10, 12, 7];
    const hr = 3;
    cols.forEach((label, c) => {
      ws.width(c, widths[c]);
      ws.set(hr, c, label, label.includes("(mm)") ? S.headR : S.head);
    });
    let r = hr;
    for (const row of rows) {
      r += 1;
      const vals = [[row.id, S.ident], [row.room, S.cell], [row.item, S.wrap]];
      if (withCircuit) vals.push([row.circuit || "-", S.cell]);
      vals.push([row.surface, S.cell], [row.from, S.wrap]);
      for (const key of ["along", "across"]) vals.push(typeof row[key] === "number" ? [row[key], S.num] : [null, S.cell]);
      const h = row.height;
      vals.push(typeof h === "number" ? [h, S.num] : [h ? capital(String(h)) : "-", S.numText]);
      vals.push([null, S.tick]);
      vals.forEach(([v, s], c) => ws.set(r, c, v, s));
    }
    const last = cols.length - 1;
    ws.merge(1, 0, 1, last, "Numbers match drawing " + drawing + ". Along: from the corner in 'Measure from'. Out: second distance for ceiling, floor and site points. Height: to the centre of the fitting above finished floor.", S.muted);
    ws.height(1, 28);
    ws.freeze(hr + 1, 1);
    ws.autoFilter(hr, 0, r, last);
    // A light rule under each room's last row.
    ws.when(hr + 1, 0, r, last, "$B" + (hr + 2) + "<>$B" + (hr + 3), { border: { bottom: C.roomRule } });
    printAs(ws, true, hr);
  }

  // ---------------------------------------------------------------- materials
  const totals = {};
  function materialsSheet(name, lines, trade) {
    const ws = book.addSheet(name);
    ws.set(0, 0, name, S.title);
    ws.merge(1, 0, 1, 7, "Quantities include the allowance in the note. Fill in or change the yellow unit prices; totals update. Prices are " + currency + ".", S.muted);
    const cols = ["Item", "Qty", "Unit", "Unit price", "Line total", "Price source", "Note"];
    const widths = [52, 8, 7, 12, 13, 32, 60];
    const hr = 3;
    cols.forEach((label, c) => {
      ws.width(c, widths[c]);
      ws.set(hr, c, label, ["Qty", "Unit price", "Line total"].includes(label) ? S.headR : S.head);
    });
    let r = hr;
    let first = null;
    let group = null;
    let sum = 0;
    let priced = 0;
    for (const ln of lines) {
      if (ln.group !== group) {
        group = ln.group;
        r += 1;
        ws.merge(r, 0, r, 6, group, S.group);
      }
      r += 1;
      first ??= r;
      ws.set(r, 0, ln.item, S.wrap);
      ws.set(r, 1, ln.qty, S.num);
      ws.set(r, 2, ln.unit, S.cell);
      if (ln.by === "others") {
        ws.set(r, 3, "By others", S.byOthers);
        ws.set(r, 4, null, S.cell);
        ws.set(r, 5, null, S.cell);
      } else {
        const ref0 = priceOf(ln.item);
        let result = "";
        if (ref0) {
          ws.set(r, 3, ref0.price, S.moneyIn);
          result = round2(ref0.price * ln.qty);
          sum += result;
          priced += 1;
        } else ws.set(r, 3, null, S.moneyIn);
        const row = r + 1;
        ws.set(r, 4, { formula: "IF(ISNUMBER(D" + row + "),B" + row + "*D" + row + ',"")', result }, S.money);
        ws.set(r, 5, ref0 ? ref0.source : null, S.source);
      }
      ws.set(r, 6, ln.note || null, S.muted);
    }
    r += 1;
    ws.set(r, 0, "Total of priced lines", S.totalLabel);
    for (const c of [1, 2, 3, 5, 6]) ws.set(r, c, null, S.totalBlank);
    ws.set(r, 4, { formula: "SUM(E" + (first + 1) + ":E" + r + ")", result: round2(sum) }, S.totalMoney);
    totals[trade] = { sheet: name, cell: ref(r, 4), lines: lines.length, priced, value: round2(sum), prices: "D" + (first + 1) + ":D" + r };
    ws.freeze(hr + 1, 1);
    printAs(ws, true, hr);
    return { ws, last: r };
  }

  setoutSheet("Electrical setting-out", takeoff.setout.electrical, true, "E-02");
  setoutSheet("Plumbing setting-out", takeoff.setout.plumbing, false, "P-02");
  const elec = materialsSheet("Electrical materials", takeoff.materials.electrical, "Electrical");
  // How the cable lengths were reached, circuit by circuit.
  let r = elec.last + 3;
  elec.ws.set(r, 0, "Cable by circuit", S.h2);
  r += 1;
  ["Circuit", "Points", "mm²", "Length (m)", "RCD"].forEach((label, c) => elec.ws.set(r, c, label, c === 0 ? S.head : S.headR));
  for (const circ of takeoff.circuits) {
    r += 1;
    elec.ws.set(r, 0, circ.circuit + "  " + circ.name, S.cell);
    elec.ws.set(r, 1, circ.points, S.num);
    elec.ws.set(r, 2, circ.size, S.dec);
    elec.ws.set(r, 3, circ.metres, S.num);
    elec.ws.set(r, 4, circ.rcd ? "30 mA" : "-", S.numText);
  }
  materialsSheet("Plumbing materials", takeoff.materials.plumbing, "Plumbing");
  materialsSheet("Carpentry materials", takeoff.materials.carpentry, "Carpentry");

  // ---------------------------------------------------------------- summary
  const s = summary;
  [34, 16, 16, 20, 40].forEach((w, c) => s.width(c, w));
  s.set(0, 0, project, S.title);
  s.set(1, 0, "Setting-out schedules and material take-off (preliminary)", S.subtitle);
  const info = [
    ["Rule set", takeoff.pack.name + ": " + takeoff.pack.sources],
    ["Generated", generated],
    ["Floor area inside walls", takeoff.floorArea.toFixed(1) + " m²"],
    ["Drawings", "E-02 Electrical setting-out, P-02 Plumbing setting-out (A3, 1:50)"],
  ];
  r = 3;
  for (const [k, v] of info) {
    s.set(r, 0, k, S.label);
    s.merge(r, 1, r, 4, v, S.wrap);
    r += 1;
  }
  r += 1;
  s.set(r, 0, "Materials", S.h2);
  r += 1;
  ["Trade", "Lines", "Lines priced", "Total " + currency].forEach((label, c) => s.set(r, c, label, c === 0 ? S.head : S.headR));
  const top = r + 1;
  let grand = 0;
  for (const trade of ["Electrical", "Plumbing", "Carpentry"]) {
    const t = totals[trade];
    r += 1;
    s.link(r, 0, "'" + t.sheet + "'!A1", trade, S.link);
    s.set(r, 1, t.lines, S.num);
    s.set(r, 2, { formula: "COUNT('" + t.sheet + "'!" + t.prices + ")", result: t.priced }, S.num);
    s.set(r, 3, { formula: "'" + t.sheet + "'!" + t.cell, result: t.value }, S.money);
    grand += t.value;
  }
  r += 1;
  s.set(r, 0, "Total of priced lines", S.totalLabel);
  s.set(r, 1, null, S.totalBlank);
  s.set(r, 2, null, S.totalBlank);
  s.set(r, 3, { formula: "SUM(D" + (top + 1) + ":D" + r + ")", result: round2(grand) }, S.totalMoney);
  r += 1;
  s.merge(r, 0, r, 4, "Only lines with a unit price are counted. Labour is not included.", S.muted);

  r += 2;
  s.set(r, 0, "Check before ordering", S.h2);
  for (const chk of takeoff.checks) {
    r += 1;
    s.set(r, 0, chk.trade, S.checkTrade);
    s.merge(r, 1, r, 4, chk.text, S.warn);
    s.height(r, 30);
  }

  r += 2;
  s.set(r, 0, "Settings used", S.h2);
  const st = takeoff.settings;
  // The job's own choices first, as written in its settings file.
  const show = (v) => (v === null ? "none" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const job = Object.entries(st.job ?? {}).flatMap(([group, values]) => Object.entries(values).map(([key, v]) => ["Job: " + group + "." + key, show(v)]));
  const rows = [
    ...(job.length ? job : [["Job settings", "None: the rule set's defaults"]]),
    ["Ceiling height", st.ceiling + " mm"],
    ["Studs / dwangs", st.studSpacing + " mm / " + st.dwangSpacing + " mm centres"],
    ["Allowances", Object.entries(st.allowance).map(([k, v]) => k + " " + Math.round(v * 100) + "%").join(", ")],
  ];
  for (const [k, v] of Object.entries(st.heights)) if (HEIGHT_NAMES[k]) rows.push([HEIGHT_NAMES[k], v + " mm"]);
  for (const [k, v] of rows) {
    r += 1;
    s.set(r, 0, k, S.label);
    s.merge(r, 1, r, 4, v, S.cell);
  }
  r += 2;
  s.merge(r, 0, r + 1, 4, "Preliminary. Positions and quantities are measured from the drawing for pricing and ordering. Confirm on site before cutting or drilling. Electrical and plumbing work must be done and certified by licensed tradespeople.", S.warn);
  s.height(r, 18);
  s.height(r + 1, 18);
  printAs(s, false);

  return book.toBuffer();
}
