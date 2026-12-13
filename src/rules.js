// Rule packs: what each jurisdiction's preliminary services layout puts where, and the
// words the sheets use. design.js reads only these values; nothing regional is coded there.
//
// "sources" says how far each pack has been checked. The China socket counts
// (GB 50096-2011 cl. 8.7.6) and the New Zealand water supply and drainage tables (NZBC
// G12/AS1 and G13/AS1-AS2) have been read from the documents themselves. The New Zealand
// RCD circuits follow a summary of AS/NZS 3000:2018's New Zealand clauses, not the text.
// Every other value is common practice written from memory and must be checked before it
// is relied on.

const EN_SYMBOLS = {
  light: "Ceiling light",
  downlight: "LED downlight",
  extlight: "Exterior wall light",
  switch: "Light switch",
  switch2: "Two-way light switch",
  fan: "Extractor fan / rangehood",
  outlet: "Double power point",
  dedicated: "Dedicated point / isolator",
  data: "TV / data point",
  smoke: "Smoke alarm (photoelectric)",
  heatpump: "Heat pump, indoor unit",
  heatpump_out: "Heat pump, outdoor unit",
  board: "Switchboard",
  meter: "Meter box (exterior)",
  hwc: "Hot water cylinder",
  tv: "Tempering valve (NZS 4617)",
  toby: "Water toby / meter at boundary",
  mv: "Main isolating valve",
  cold_pt: "Cold water point",
  hot_pt: "Hot water point",
  gully: "Gully trap",
  org: "Overflow relief gully",
  floordrain: "Floor waste",
  io: "Inspection opening",
  vent: "Vent pipe, size in mm beside it",
  sewer: "Sewer connection at boundary",
};
const EN_LINES = {
  switching: "Switching link",
  cold: "Cold water supply",
  hot: "Hot water supply",
  tempered: "Tempered hot water (50 °C max)",
  waste: "Waste pipe (40/50)",
  soil: "WC soil pipe (100)",
  drain: "Sanitary drain (100)",
  refrig: "Heat pump pipe run",
};
// New Zealand runs carry their size and fall as labels, so the legend names only the kind.
const NZ_LINES = {
  ...EN_LINES,
  hot: "Hot water supply (untempered)",
  waste: "Waste pipe to gully",
  soil: "WC discharge pipe",
  drain: "Sanitary drain",
};
const EN_FIXTURES = {
  kitchen_sink: "kitchen sink", basin: "basin", vanity: "vanity", bathtub: "bath", shower: "shower",
  laundry_sink: "laundry tub", bidet: "bidet", washer: "washing machine", dishwasher: "dishwasher", wc: "WC", floor_drain: "floor waste",
};
const EN_TEXT = {
  electricalTitle: "ELECTRICAL PLAN  (preliminary)",
  plumbingTitle: "PLUMBING + DRAINAGE PLAN  (preliminary)",
  circuitHeading: "Circuit schedule (indicative)",
  fixturesHeading: "Fixtures connected",
  toSewer: "To sewer",
  count: (n, what) => n + " x " + what,
};
const depth = (mm) => (mm / 1000).toFixed(2) + " m";

// G12/AS1 Table 4, one column for each way the cylinder is supplied: the smallest nominal
// size (mm) of the tempering valve and of the pipe to each fixture, for runs up to 20 m
// (Note 2). Where the table offers 15 mm as an option the main figure is used. The washing
// machine is not in the table and takes the laundry's size. kit lists the valves the
// cylinder needs for that supply (G12/AS1 6.2 to 6.4 and 6.8).
const HOT_SUPPLIES = {
  mains: {
    name: "mains pressure, over 300 kPa at the valve",
    valveMin: 15,
    pipe: { toValve: 20, shower: 20, kitchen_sink: 15, laundry_sink: 15, washer: 15, bathtub: 15, basin: 10, vanity: 10, bidet: 10 },
    kit: "Mains pressure valve set: isolating valve, strainer, pressure limiting valve, non-return valve, expansion control valve, vacuum relief valve",
  },
  low: {
    name: "low pressure, 30 to 120 kPa at the valve",
    valveMin: 20,
    pipe: { toValve: 20, shower: 20, kitchen_sink: 20, laundry_sink: 20, washer: 20, bathtub: 20, basin: 15, vanity: 15, bidet: 15 },
    kit: "Low pressure valve set to the cylinder maker's instructions: isolating valve, strainer, pressure reducing valve, non-return valve, relief valve or open vent",
  },
  "header-tank": {
    name: "header tank, 20 to 30 kPa at the valve",
    valveMin: 25,
    pipe: { toValve: 25, shower: 20, kitchen_sink: 20, laundry_sink: 20, washer: 20, bathtub: 20, basin: 15, vanity: 15, bidet: 15 },
    kit: "Open vented cylinder: feed from the header tank and an open vent pipe (G12/AS1 6.8)",
  },
};

const NZ = {
  id: "nz",
  name: "New Zealand",
  sources:
    "Water supply and drainage from NZBC G12/AS1 (6.14, Tables 3, 4 and 8B, Figure 16) and G13/AS1-AS2 (AS1 Tables 2, 4, 5 and 6; AS2 3.3, 3.5, 3.6, 4.1, Table 2, Figure 7), read Dec 2026. Electrical: AS/NZS 3000:2018 with Amendments 1 to 3, the edition the Electricity (Safety) Regulations 2010 require from 13 November 2026; RCDs on lighting and socket-outlet circuits from a summary of its New Zealand clauses. The rest of the electrical layout and the setting-out heights: common NZ practice, not yet checked against AS/NZS 3000:2018 or NZBC F7",
  // The take-off (setting-out schedules and materials) names New Zealand products and
  // standards, so only this rule set has one. Reference prices are public retail prices;
  // every other unit price is left for the tradesperson to fill in.
  takeoff: {
    currency: "NZD incl GST",
    prices: [
      { item: "GIB Standard 10 mm 2400x1200", price: 36.72, source: "Bunnings NZ, Dec 2026" },
      { item: "Framing 90x45 SG8 H1.2", price: 7.78, source: "Bunnings NZ, Dec 2026" },
      { item: "Double power point", price: 29.99, source: "Bunnings NZ, Dec 2026 (PDL Iconic)" },
    ],
  },
  // Setting-out heights (mm above finished floor, to the centre of the fitting) and the
  // take-off allowances. Common practice, to be confirmed for each job.
  setout: {
    ceiling: 2400,
    heights: {
      switch: 1100, outlet: 300, bench: 1100, bathOutlet: 1100, outdoorOutlet: 450, data: 300,
      oven: 1100, fridge: 1100, dishwasher: 300, towelRail: 500, washer: 1100, heatPump: 1200,
      airCon: 2200, rangehood: 2000, waterHeater: 1100, board: 1500, meter: 1500, heatpumpIndoor: 2200, extlight: 2000,
    },
    plumbing: {
      supply: { basin: 500, vanity: 500, kitchen_sink: 500, bathtub: 650, shower: 1000, wc: 200, washer: 1000, dishwasher: 450, laundry_sink: 500, bidet: 300 },
      waste: { basin: 450, vanity: 450, kitchen_sink: 400, laundry_sink: 400, washer: 900, bathtub: "floor", shower: "floor", wc: "floor", floor_drain: "floor", bidet: "floor", dishwasher: "sink" },
    },
    studSpacing: 600,
    dwangSpacing: 800,
    allowance: { cable: 0.15, pipe: 0.1, timber: 0.1, board: 0.1, trim: 0.1 },
  },
  power: {
    bedside: true,
    bedroomExtra: (m2) => (m2 > 14 ? 2 : 1),
    livingTotal: (freeLen) => Math.max(3, Math.round(freeLen / 3500)),
    tvPoint: true,
    wallSpacing: null,
    kitchenBench: { spacing: 1200, min: 1, max: Infinity, tag: null },
    fridge: true,
    oven: true,
    rangehood: "fan",
    dishwasher: true,
    bath: { towelRail: true, outlets: 0, outletTag: null, nearBasin: false, waterHeater: false },
    laundry: { washer: true, general: 1 },
    hall: (len) => Math.max(1, Math.round(len / 6000)),
    entry: 1,
    office: 3,
    garage: 2,
    other: 2,
    airCon: false,
    outdoor: false,
  },
  smoke: { rooms: ["bedroom", "living"], hallWithin: 3000 },
  heatPump: true,
  meterOutside: true,
  glyphs: {},
  plumbing: {
    trap: "gully",
    floorDrains: [],
    heaterRooms: ["laundry", "storage", "bath", "entry", "hall"],
    // Supply pipes run in the ceiling space and drop to each outlet, or under the floor and
    // rise ("floor"); the plan is the same either way.
    waterRoute: "ceiling",
    // NZBC G12/AS1. A job's settings (settings.js) can change the supply and the rest.
    hotWater: {
      supplies: HOT_SUPPLIES,
      supply: "mains",
      valveMin: HOT_SUPPLIES.mains.valveMin,
      pipe: HOT_SUPPLIES.mains.pipe,
      maxRun: 20000,
      // Fixtures for personal hygiene take water at 50 °C at most, 45 °C in early childhood
      // centres, schools, aged care and hospitals (6.14.1).
      tempered: ["shower", "bathtub", "basin", "vanity", "bidet"],
      maxTemp: 50,
      // With a wetback or solar heating on the cylinder every fixture takes tempered water
      // (Figure 16 Note 3).
      temperAll: false,
      // At least 1 m of copper from the cylinder to the tempering valve (Figure 16 Note 2).
      copperMin: 1000,
      // The relief valve drains: length in metres plus changes of direction at most 12
      // (6.7.2 f).
      reliefLimit: 12,
      // G12/AS1 gives flow rates for cold water (Table 3), not sizes: these are assumed.
      cold: { main: 20, spine: 20, branch: 15 },
    },
    // NZBC G13/AS1 (sanitary plumbing) and G13/AS2 (drainage).
    drainage: {
      // AS1 Table 2: discharge units, and the smallest trap and discharge pipe (mm).
      units: {
        basin: { du: 1, min: 32 }, vanity: { du: 1, min: 32 }, bidet: { du: 1, min: 32 }, bathtub: { du: 4, min: 40 }, shower: { du: 2, min: 40 },
        kitchen_sink: { du: 3, min: 40 }, dishwasher: { du: 3, min: 40 }, laundry_sink: { du: 5, min: 40 }, washer: { du: 5, min: 40 }, wc: { du: 4, min: 80 },
      },
      // AS1 Table 4: the most discharge units a graded discharge pipe carries, by size (mm)
      // and fall (1 in n).
      pipes: {
        32: { 20: 1 },
        40: { 20: 6, 30: 5, 40: 4 },
        50: { 20: 15, 30: 10, 40: 8 },
        65: { 20: 51, 30: 29, 40: 21 },
        80: { 20: 65, 30: 39, 40: 27, 50: 20, 60: 16 },
        100: { 20: 376, 30: 248, 40: 182, 50: 142, 60: 115 },
      },
      // AS2 Table 2: the same for drains.
      drains: {
        80: { 20: 215, 40: 100, 60: 61, 80: 44, 100: 34 },
        100: { 20: 515, 40: 255, 60: 205, 80: 149, 100: 122, 120: 104 },
        150: { 20: 2920, 40: 1790, 60: 1310, 80: 1040, 100: 855, 120: 760, 140: 677, 160: 611, 180: 558, 200: 515 },
      },
      pipeFall: 40,
      wcFall: 40,
      // Drains at 1:60: at 1:80 or flatter they need levelling devices (AS2 5.2.2), and on a
      // drain flatter than 1:60 every WC needs its own vent (AS1 Table 5). Steeper is better
      // where the connection allows (AS2 3.5.2).
      drainFall: 60,
      // 80 mm is allowed for a drain that serves only wastes (AS2 3.6.2); 100 is used throughout.
      drainMin: 100,
      // The WC discharge pipe: Table 2 allows 80, but at 100 it runs 6 m before it needs a
      // vent of its own (AS1 Table 5).
      soilPipe: 100,
      // Discharge pipes longer than these need their own vent (AS1 Table 5).
      wasteVentOver: 3500,
      soilVentOver: { 80: 1500, 100: 6000 },
      // Vent sizes (AS1 Table 6): by the discharge pipe's size, and for a branch drain by
      // the discharge units it carries. The main drain takes an 80 mm open vent (AS2 4.2.1).
      fixtureVent: { 32: 32, 40: 32, 50: 40, 65: 40, 80: 40, 100: 40 },
      branchVent: [[15, 40], [65, 50], [376, 65], [Infinity, 80]],
      mainVent: 80,
      branchVentOver: 10000,
      // Cover over the drain at its head, enough for the trench in AS2 Figure 7 (a); less
      // needs a granular surround (375 mm) or a concrete cap (125 mm). Bedding under the
      // pipe is at least 100 mm (Figure 7).
      cover: 500,
      bedding: 100,
      // The drain runs this far out from the outside walls.
      offset: 800,
      // When the job knows them: the invert depth of the council connection, which sets the
      // drain's fall, and the depth of the foundation's underside, for the trench check
      // (AS2 5.6.1, Figure 8).
      connectionDepth: null,
      foundationDepth: null,
      // Access points (AS2 5.7.4): just inside the boundary, and on straight runs at most
      // 50 m apart where they are rodding points.
      boundaryAccess: 500,
      accessEvery: 50000,
    },
  },
  circuits: {
    order: ["L1", "L2", "P1", "P2", "P3", "P4", "C1", "C2", "C3"],
    map: { lp: "L1", lq: "L2", pk: "P1", pg: "P2", pw: "P2", ex: "P2", pb: "P3", pl: "P4", ov: "C1", hw: "C2", hp: "C3" },
    names: {
      L1: "Lighting, living areas + outside",
      L2: "Lighting, bedrooms, bath, hall, alarms",
      P1: "Power, kitchen bench",
      P2: "Power, living, entry, hall, bath",
      P3: "Power, bedrooms",
      P4: "Power, laundry / garage",
      C1: "Oven / hob (isolator)",
      C2: "Hot water cylinder",
      C3: "Heat pump",
    },
    // Circuits protected by a 30 mA RCD: lighting and socket outlets (AS/NZS 3000:2018,
    // New Zealand). The oven, cylinder and heat pump are wired direct, so it is the
    // electrician's choice there. mark goes after the circuit's point count in the schedule.
    rcd: {
      circuits: ["L1", "L2", "P1", "P2", "P3", "P4"],
      mark: "RCD",
      note: "RCD: 30 mA, on the lighting and power circuits (AS/NZS 3000:2018)",
    },
  },
  tags: { ext: "EXT", oven: "OV", rangehood: "RH", dishwasher: "DW", fridge: "F", towelRail: "HTR", washer: "WM", tv: "TV", heatPump: "HP", airCon: "AC", waterHeater: "HWC", outdoor: "WP" },
  symbols: EN_SYMBOLS,
  lines: NZ_LINES,
  fixtures: EN_FIXTURES,
  text: {
    ...EN_TEXT,
    pipeLabel: (size, fall) => size + " @ 1:" + fall,
    depthTag: (mm) => depth(mm) + " deep",
    unitsEach: (du, n) => ", " + du + " DU" + (n > 1 ? " each" : ""),
    temperedPoint: "Tempered hot water point",
    hotWaterRows: (h) => [
      { text: "Water supply (G12/AS1)", bold: true, gap: true },
      { text: "Cylinder supply: " + h.supplyName },
      { text: "Cylinder thermostat at 60 °C or more" },
      ...(h.tempered ? [{ text: "Tempering valve: " + (h.temperAll ? "every fixture" : "bath, shower and basin") + " " + h.maxTemp + " °C max" }] : []),
      { text: "Longest hot run " + (h.longest / 1000).toFixed(1) + " m" + (h.longest > h.limit ? ", over the " + h.limit / 1000 + " m the sizes assume" : " (sizes assume " + h.limit / 1000 + " m at most)") },
      { text: "Pipes along the walls " + (h.route === "floor" ? "under the floor, rising" : "in the ceiling, dropping") + " to each outlet" },
      ...(h.typical.hot || h.typical.tempered
        ? [{ text: "Unless marked: " + [["hot", "hot"], ["tempered", "tempered"]].filter(([k]) => h.typical[k]).map(([k, name]) => name + " " + h.typical[k]).join(", ") + " mm" }]
        : []),
      { text: "Cold " + h.cold.main + " mm main" + (h.cold.spine === h.cold.main ? " and shared runs" : ", " + h.cold.spine + " mm shared runs") + ", " + h.cold.branch + " mm to one outlet (assumed)" },
    ],
    drainageRows: (d) => [
      { text: "Drainage (G13/AS1, AS2)", bold: true, gap: true },
      { text: d.du + " discharge units, drain " + d.size + " mm at 1:" + d.fall },
      { text: "Invert " + depth(d.headDepth) + " deep at the head, " + depth(d.boundaryDepth) + " at the boundary" },
      { text: d.overflowGully ? "ORG dish 150 mm below the lowest fixture overflow" : "Add an overflow relief gully (G13/AS2 3.3.2)" },
      {
        text:
          "Unless marked: " +
          [["waste", "waste"], ["soil", "WC"], ["drain", "drain"]]
            .filter(([k]) => d.typical[k])
            .map(([k, name]) => name + " " + d.typical[k])
            .join(", "),
      },
    ],
    electricalNotes: [
      "For discussion only. Final design, circuits and",
      "certification by a registered electrician (AS/NZS 3000:2018).",
      "Rules: NZ common practice apart from the RCDs, not yet checked",
      "against the standards.",
    ],
    plumbingNotes: [
      "For discussion only. Depths assume level ground: confirm the",
      "council connection depth before setting levels. A certifying",
      "plumber and drainlayer confirm sizes, falls and vents, and the",
      "work needs building consent (NZBC G12/G13).",
    ],
  },
};

const AU = {
  ...NZ,
  id: "au",
  takeoff: null,
  name: "Australia",
  sources: "Common Australian practice, not yet checked against AS/NZS 3000:2018, NCC, AS/NZS 3500",
  // The New Zealand water supply and drainage tables do not apply under AS/NZS 3500.
  plumbing: { ...NZ.plumbing, hotWater: null, drainage: null },
  lines: EN_LINES,
  smoke: { rooms: ["bedroom"], hallWithin: 3000, interconnected: true },
  symbols: { ...EN_SYMBOLS, heatpump: "Split system AC, indoor unit", heatpump_out: "Split system AC, outdoor unit", toby: "Water meter at boundary", gully: "Overflow relief gully (ORG)", hwc: "Hot water system", smoke: "Smoke alarm (interconnected)" },
  // Australia's own RCD rules differ from New Zealand's and are not written here yet.
  circuits: { ...NZ.circuits, names: { ...NZ.circuits.names, C2: "Hot water system", C3: "Split system AC" }, rcd: null },
  tags: { ...NZ.tags, heatPump: "AC", waterHeater: "HWS" },
  text: {
    ...NZ.text,
    electricalNotes: [
      "For discussion only. Final design and certification by a",
      "licensed electrician (AS/NZS 3000:2018). Smoke alarms interconnected (NCC).",
      "Rules: Australian common practice, not yet checked against the standards.",
    ],
    plumbingNotes: [
      "For discussion only. Sizes, falls and venting by a licensed",
      "plumber (AS/NZS 3500), ORG below the lowest fixture.",
    ],
  },
};

const US = {
  ...NZ,
  id: "us",
  takeoff: null,
  name: "United States",
  sources: "NEC 210.52 and IRC R314 as remembered, not yet checked against the code text",
  lines: EN_LINES,
  setout: {
    ...NZ.setout,
    ceiling: 2440,
    heights: { ...NZ.setout.heights, switch: 1220, outlet: 400, bench: 1070, bathOutlet: 1070, outdoorOutlet: 450, data: 400, towelRail: 500 },
    studSpacing: 400,
  },
  power: {
    ...NZ.power,
    bedroomExtra: () => 1,
    livingTotal: () => 3,
    wallSpacing: 3600,
    kitchenBench: { spacing: 1200, min: 1, max: Infinity, tag: "GFCI" },
    oven: true,
    rangehood: "fan",
    bath: { towelRail: false, outlets: 1, outletTag: "GFCI", nearBasin: true, waterHeater: false },
    hall: (len) => (len >= 3000 ? 1 : 0),
    outdoor: true,
  },
  smoke: { rooms: ["bedroom"], hallWithin: 3000, interconnected: true },
  heatPump: false,
  plumbing: { trap: "none", floorDrains: [], heaterRooms: ["laundry", "storage", "garage", "hall", "entry", "bath"] },
  circuits: {
    order: ["L1", "L2", "K1", "R1", "R2", "B1", "D1", "D2", "X1"],
    map: { lp: "L1", lq: "L2", pk: "K1", pg: "R1", pb: "R2", pw: "B1", ex: "X1", pl: "D1", ov: "D2", hw: "D1" },
    names: {
      L1: "Lighting, living areas + outside",
      L2: "Lighting, bedrooms, bath, hall, alarms",
      K1: "Kitchen countertop (20 A, GFCI)",
      R1: "Receptacles, living / hall",
      R2: "Receptacles, bedrooms (AFCI)",
      B1: "Bathroom (20 A, GFCI)",
      D1: "Laundry / water heater",
      D2: "Range",
      X1: "Outdoor (GFCI)",
    },
  },
  symbols: { ...EN_SYMBOLS, outlet: "Duplex receptacle", dedicated: "Dedicated receptacle / disconnect", board: "Panelboard", meter: "Meter (exterior)", hwc: "Water heater", toby: "Water meter", io: "Cleanout", sewer: "Sewer connection", smoke: "Smoke alarm (interconnected)" },
  tags: { ...NZ.tags, oven: "RANGE", towelRail: "", washer: "W", waterHeater: "WH", outdoor: "WP GFCI" },
  text: {
    ...EN_TEXT,
    electricalNotes: [
      "For discussion only. Design and permit by a licensed electrician.",
      "Receptacles: no point along a wall more than 6 ft (1.8 m) from one,",
      "counters within 24 in (600 mm) (NEC 210.52, to be checked).",
    ],
    plumbingNotes: [
      "For discussion only. Sizing, venting and permit by a licensed",
      "plumber under the local plumbing code.",
    ],
  },
};

const CN = {
  id: "cn",
  takeoff: null,
  name: "China",
  sources: "插座数量按 GB 50096-2011 第 8.7.6 条（已核对原文），其余为常见做法，待核对",
  setout: {
    ...NZ.setout,
    ceiling: 2700,
    heights: { ...NZ.setout.heights, switch: 1300, outlet: 300, bench: 1100, bathOutlet: 1500, data: 300, airCon: 2200, rangehood: 2100, waterHeater: 1800, fridge: 300, washer: 1300, board: 1800 },
  },
  glyphs: { hwc: "热水", board: "AL", gully: "井", toby: "表" },
  power: {
    bedside: true,
    bedroomExtra: () => 0,
    livingTotal: () => 3,
    tvPoint: true,
    wallSpacing: null,
    kitchenBench: { spacing: 1200, min: 2, max: 2, tag: "防溅" },
    fridge: true,
    oven: false,
    rangehood: "socket",
    dishwasher: true,
    bath: { towelRail: false, outlets: 1, outletTag: "防溅", nearBasin: true, waterHeater: true },
    laundry: { washer: true, general: 0 },
    hall: () => 0,
    entry: 0,
    office: 2,
    garage: 1,
    other: 1,
    airCon: true,
    outdoor: false,
  },
  smoke: null,
  heatPump: false,
  meterOutside: false,
  plumbing: { trap: "gully", floorDrains: ["bath", "laundry"], heaterRooms: ["bath", "laundry", "kitchen"] },
  circuits: {
    order: ["WL1", "WL2", "WX1", "WX2", "WX3", "WX4", "WX5", "WK1"],
    map: { lp: "WL1", lq: "WL2", pg: "WX1", ex: "WX1", pk: "WX2", pw: "WX3", hw: "WX3", pb: "WX4", pl: "WX5", ac: "WK1" },
    names: {
      WL1: "照明（客厅、厨房、门厅、室外）",
      WL2: "照明（卧室、卫生间、走廊）",
      WX1: "普通插座（客厅、门厅、走廊）",
      WX2: "厨房插座（防溅）",
      WX3: "卫生间插座（防溅）、电热水器",
      WX4: "卧室插座",
      WX5: "洗衣机",
      WK1: "空调插座",
    },
  },
  tags: { ext: "室外", oven: "", rangehood: "油烟机", dishwasher: "洗碗机", fridge: "冰箱", towelRail: "", washer: "洗衣机", tv: "电视", heatPump: "", airCon: "空调", waterHeater: "热水", outdoor: "" },
  symbols: {
    light: "吸顶灯", downlight: "筒灯", extlight: "室外壁灯", switch: "单控开关", switch2: "双控开关",
    fan: "排气扇 / 油烟机", outlet: "插座（三孔＋两孔）", dedicated: "专用插座", data: "电视 / 网络插座",
    smoke: "烟感探测器", heatpump: "空调室内机", heatpump_out: "空调室外机", board: "户内配电箱",
    meter: "电表箱", hwc: "电热水器", toby: "水表", mv: "总阀", cold_pt: "冷水点位", hot_pt: "热水点位",
    gully: "检查井", floordrain: "地漏", io: "清扫口", sewer: "接市政污水",
  },
  lines: { switching: "开关控制线", cold: "冷水管", hot: "热水管", waste: "排水管（DN50）", soil: "坐便排水管（DN100）", drain: "室外排水管（DN100）", refrig: "空调冷媒管" },
  fixtures: { kitchen_sink: "厨房水槽", basin: "洗手盆", vanity: "洗手台", bathtub: "浴缸", shower: "淋浴", laundry_sink: "洗衣池", bidet: "净身盆", washer: "洗衣机", dishwasher: "洗碗机", wc: "马桶", floor_drain: "地漏" },
  text: {
    electricalTitle: "电气平面图（初步）",
    plumbingTitle: "给排水平面图（初步）",
    circuitHeading: "回路表（示意）",
    fixturesHeading: "用水点位",
    toSewer: "接市政",
    count: (n, what) => what + " " + n + " 个",
    electricalNotes: [
      "插座数量按《住宅设计规范》GB 50096-2011 第 8.7.6 条，",
      "卧室 2 组、起居室 3 组、厨房 2 组、卫生间 1 组，冰箱、油烟机、",
      "洗衣机、空调、热水另设专用插座。厨房、卫生间用防溅水型，",
      "1.8 m 及以下用安全型。仅供讨论，施工图由注册电气工程师确认。",
    ],
    plumbingNotes: [
      "仅供讨论。管径、坡度、通气和报建",
      "由给排水设计师按当地规范确认。",
    ],
  },
};

export const RULE_PACKS = { nz: NZ, au: AU, us: US, cn: CN };

