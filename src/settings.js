// Settings for one job: the choices a plumber or drainlayer makes that the plan cannot show,
// checked and merged into the New Zealand rules. Every value is optional; anything left out
// keeps the rule pack's default.
//
//   {
//     "hotWater":   { "supply": "mains", "maxTemperature": 50, "temperAll": false, "pipeSizes": { "basin": 15 } },
//     "coldWater":  { "main": 20, "spine": 20, "branch": 15 },
//     "waterPipes": { "route": "ceiling" },
//     "drainage":   { "wasteFall": 40, "wcFall": 40, "drainFall": 60, "cover": 500, "drainSize": 100,
//                     "wcPipe": 100, "offset": 800, "connectionDepth": null, "foundationDepth": null }
//   }

const NOMINAL = [10, 15, 20, 25, 32, 40, 50];
const HOT_FIXTURES = ["shower", "kitchen_sink", "laundry_sink", "washer", "bathtub", "basin", "vanity", "bidet"];

const oneOf = (values) => ({ check: (v) => values.includes(v), want: "one of " + values.map((x) => JSON.stringify(x)).join(", ") });
const whole = (lo, hi, nullable = false) => ({
  check: (v) => (nullable && v === null) || (Number.isInteger(v) && v >= lo && v <= hi),
  want: "a whole number from " + lo + " to " + hi + (nullable ? ", or null" : ""),
});
const yesNo = { check: (v) => typeof v === "boolean", want: "true or false" };

const SCHEMA = {
  hotWater: {
    supply: oneOf(["mains", "low", "header-tank"]),
    maxTemperature: oneOf([50, 45]),
    temperAll: yesNo,
    pipeSizes: "fixtures",
  },
  coldWater: { main: oneOf(NOMINAL), spine: oneOf(NOMINAL), branch: oneOf(NOMINAL) },
  waterPipes: { route: oneOf(["ceiling", "floor"]) },
  drainage: {
    wasteFall: whole(20, 40),
    wcFall: whole(20, 60),
    drainFall: whole(20, 200),
    cover: whole(125, 3000),
    drainSize: oneOf([80, 100, 150]),
    wcPipe: oneOf([80, 100]),
    offset: whole(300, 5000),
    connectionDepth: whole(200, 6000, true),
    foundationDepth: whole(0, 3000, true),
  },
};

const plain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** Check settings against the schema; throws with every problem found, one per line. */
export function checkSettings(settings) {
  const problems = [];
  if (!plain(settings)) throw new Error("Settings must be an object, like { \"drainage\": { \"drainFall\": 40 } }.");
  for (const [group, values] of Object.entries(settings)) {
    const spec = SCHEMA[group];
    if (!spec) {
      problems.push("unknown section " + JSON.stringify(group) + "; the sections are " + Object.keys(SCHEMA).join(", "));
      continue;
    }
    if (!plain(values)) {
      problems.push(group + " must be an object");
      continue;
    }
    for (const [key, v] of Object.entries(values)) {
      const rule = spec[key];
      const name = group + "." + key;
      if (!rule) problems.push("unknown setting " + name + "; " + group + " has " + Object.keys(spec).join(", "));
      else if (rule === "fixtures") {
        if (!plain(v)) problems.push(name + " must map fixtures to sizes, like { \"basin\": 15 }");
        else
          for (const [fx, size] of Object.entries(v)) {
            if (!HOT_FIXTURES.includes(fx)) problems.push(name + ": unknown fixture " + JSON.stringify(fx) + "; use " + HOT_FIXTURES.join(", "));
            else if (!NOMINAL.includes(size)) problems.push(name + "." + fx + " must be " + oneOf(NOMINAL).want + ", got " + JSON.stringify(size));
          }
      } else if (!rule.check(v)) problems.push(name + " must be " + rule.want + ", got " + JSON.stringify(v));
    }
  }
  if (problems.length) throw new Error("Settings: " + problems.join("; "));
}

/** The settings as "section.key value" pairs, for a report. */
export function describeSettings(settings) {
  const out = [];
  for (const [group, values] of Object.entries(settings ?? {}))
    for (const [key, v] of Object.entries(values)) out.push(group + "." + key + " " + JSON.stringify(v));
  return out;
}

/** A rule pack with the job's settings applied. The pack itself is left unchanged. */
export function applySettings(pack, settings) {
  if (!settings || !Object.keys(settings).length) return pack;
  checkSettings(settings);
  const hw0 = pack.plumbing?.hotWater;
  const dr0 = pack.plumbing?.drainage;
  if (!hw0 || !dr0) throw new Error("Settings change the New Zealand water supply and drainage rules, so they work with the nz rules only, not " + pack.name + ".");
  const h = settings.hotWater ?? {};
  const c = settings.coldWater ?? {};
  const d = settings.drainage ?? {};
  const supply = h.supply ?? hw0.supply;
  const table = hw0.supplies[supply];
  const pipe = { ...table.pipe };
  for (const [fx, size] of Object.entries(h.pipeSizes ?? {})) {
    if (size < table.pipe[fx]) throw new Error("Settings: hotWater.pipeSizes." + fx + " is " + size + " mm, smaller than the " + table.pipe[fx] + " mm G12/AS1 Table 4 allows for " + table.name + ".");
    pipe[fx] = size;
  }
  const maxTemp = h.maxTemperature ?? hw0.maxTemp;
  const hotWater = { ...hw0, supply, valveMin: table.valveMin, pipe, maxTemp, temperAll: h.temperAll ?? hw0.temperAll, cold: { ...hw0.cold, ...c } };
  const pick = (key, setting) => (setting in d ? d[setting] : dr0[key]);
  const drainage = {
    ...dr0,
    pipeFall: pick("pipeFall", "wasteFall"),
    wcFall: pick("wcFall", "wcFall"),
    drainFall: pick("drainFall", "drainFall"),
    cover: pick("cover", "cover"),
    drainMin: pick("drainMin", "drainSize"),
    soilPipe: pick("soilPipe", "wcPipe"),
    offset: pick("offset", "offset"),
    connectionDepth: pick("connectionDepth", "connectionDepth"),
    foundationDepth: pick("foundationDepth", "foundationDepth"),
  };
  return {
    ...pack,
    plumbing: { ...pack.plumbing, hotWater, drainage, waterRoute: settings.waterPipes?.route ?? pack.plumbing.waterRoute },
    lines: { ...pack.lines, tempered: "Tempered hot water (" + maxTemp + " °C max)" },
    settings,
  };
}
