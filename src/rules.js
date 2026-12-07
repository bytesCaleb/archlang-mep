// Rule packs: what each jurisdiction's preliminary services layout puts where, and the
// words the sheets use. design.mjs reads only these values; nothing regional is coded there.
//
// "sources" says how far each pack has been checked. Only the China socket counts have
// been read from the standard itself (GB 50096-2011 cl. 8.7.6); every other value is
// common practice written from memory and must be checked before it is relied on.
//
// The China pack avoids four characters (full-width colon and semicolon, 器 and 具): the
// PNG export draws them as empty boxes even though the bundled CJK font has them.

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
  toby: "Water toby / meter at boundary",
  cold_pt: "Cold water point",
  hot_pt: "Hot water point",
  gully: "Gully trap",
  floordrain: "Floor waste",
  io: "Inspection opening",
  sewer: "Sewer connection at boundary",
};
const EN_LINES = {
  switching: "Switching link",
  cold: "Cold water supply",
  hot: "Hot water supply",
  waste: "Waste pipe (40/50)",
  soil: "WC soil pipe (100)",
  drain: "Sanitary drain (100)",
  refrig: "Heat pump pipe run",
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

const NZ = {
  id: "nz",
  name: "New Zealand",
  sources: "Common NZ practice, not yet checked against AS/NZS 3000, NZBC F7, G12, G13",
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
  plumbing: { trap: "gully", floorDrains: [], heaterRooms: ["laundry", "storage", "bath", "entry", "hall"] },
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
  },
  tags: { ext: "EXT", oven: "OV", rangehood: "RH", dishwasher: "DW", fridge: "F", towelRail: "HTR", washer: "WM", tv: "TV", heatPump: "HP", airCon: "AC", waterHeater: "HWC", outdoor: "WP" },
  symbols: EN_SYMBOLS,
  lines: EN_LINES,
  fixtures: EN_FIXTURES,
  text: {
    ...EN_TEXT,
    electricalNotes: [
      "For discussion only. Final design, circuits and",
      "certification by a registered electrician (AS/NZS 3000).",
      "Rules: NZ common practice, not yet checked against the standards.",
    ],
    plumbingNotes: [
      "For discussion only. Pipe sizes, falls, venting and",
      "consent by a certifying plumber and drainlayer (NZBC G12/G13).",
    ],
  },
};

const AU = {
  ...NZ,
  id: "au",
  takeoff: null,
  name: "Australia",
  sources: "Common Australian practice, not yet checked against AS/NZS 3000, NCC, AS/NZS 3500",
  smoke: { rooms: ["bedroom"], hallWithin: 3000, interconnected: true },
  symbols: { ...EN_SYMBOLS, heatpump: "Split system AC, indoor unit", heatpump_out: "Split system AC, outdoor unit", toby: "Water meter at boundary", gully: "Overflow relief gully (ORG)", hwc: "Hot water system", smoke: "Smoke alarm (interconnected)" },
  circuits: { ...NZ.circuits, names: { ...NZ.circuits.names, C2: "Hot water system", C3: "Split system AC" } },
  tags: { ...NZ.tags, heatPump: "AC", waterHeater: "HWS" },
  text: {
    ...NZ.text,
    electricalNotes: [
      "For discussion only. Final design and certification by a",
      "licensed electrician (AS/NZS 3000). Smoke alarms interconnected (NCC).",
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
      WX3: "卫生间插座（防溅）、电热水炉",
      WX4: "卧室插座",
      WX5: "洗衣机",
      WK1: "空调插座",
    },
  },
  tags: { ext: "室外", oven: "", rangehood: "油烟机", dishwasher: "洗碗机", fridge: "冰箱", towelRail: "", washer: "洗衣机", tv: "电视", heatPump: "", airCon: "空调", waterHeater: "热水", outdoor: "" },
  symbols: {
    light: "吸顶灯", downlight: "筒灯", extlight: "室外壁灯", switch: "单控开关", switch2: "双控开关",
    fan: "排气扇 / 油烟机", outlet: "插座（三孔＋两孔）", dedicated: "专用插座", data: "电视 / 网络插座",
    smoke: "烟感探测", heatpump: "空调室内机", heatpump_out: "空调室外机", board: "户内配电箱",
    meter: "电表箱", hwc: "电热水炉", toby: "水表", cold_pt: "冷水点位", hot_pt: "热水点位",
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

