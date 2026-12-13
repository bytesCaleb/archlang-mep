# archlang-mep

Preliminary electrical and plumbing sheets, setting-out schedules and a material take-off
for [ArchLang](https://github.com/ChanMeng666/archlang) floor plans.

Give it a floor plan. It lays out lights, switches, power points, smoke alarms and the hot,
cold and waste points, then draws the services sheets. With the New Zealand rules it also
numbers every point on a setting-out sheet, lists where each one goes, and counts the
materials for the electrician, the plumber and the builder.

> **Preliminary, for discussion with the trades.** This is not a design and not a compliance
> check. Electrical and plumbing work must be designed, done and certified by licensed
> tradespeople. The New Zealand water supply and drainage follow the tables in NZBC G12 and
> G13; apart from RCD protection, the electrical rules are common practice and have not
> been checked against AS/NZS 3000:2018. archlang-mep is not part of ArchLang and is not
> reviewed by its maintainers.

![Electrical sheet for the example house](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/electrical-sheet.png)

## What you get

| File | What it is |
| --- | --- |
| `electrical.*`, `plumbing.*` | Services sheets E-01 and P-01, on the plan's own paper and scale, with a legend and a circuit or fixture schedule |
| `electrical-setout.*`, `plumbing-setout.*` | Setting-out sheets E-02 and P-02: A3 portrait at 1:50, every point numbered (E01, P01, ...) |
| `setout-and-materials.xlsx` | A summary, both setting-out schedules, and the electrical, plumbing and carpentry materials with unit prices to fill in |
| `takeoff.json` | The same schedules and quantities as data |

Drawings come as SVG, PNG, PDF and DXF. Setting-out sheets and the take-off need the New
Zealand rules (`nz`, the default); the other rule sets give the services sheets only.

### Setting-out sheet and schedule

Each number on the drawing is one row of the schedule: which room, which wall, which corner
to measure from, how far along, and how high. The last column is for ticking off on site.

![Electrical setting-out sheet](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/electrical-setout.png)

![Electrical setting-out schedule](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/schedule.png)

Close points get their own number, nearest their own mark, so a hot and a cold point are
never read the wrong way round. Waste outlets are marked with a ring:

![Bath and kitchen on the plumbing setting-out sheet](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/plumbing-setout-detail.png)

### Materials

Quantities carry an allowance (cable 15 %, pipe, timber, board and trim 10 %). Fill in the
yellow unit prices and the line totals and the summary update. A few public retail prices
are filled in as a starting point. Items another trade supplies, like the heat pump, are
listed for wiring and marked "By others".

![Electrical materials](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/materials.png)

The summary also lists what the drawing cannot settle, such as open-plan gaps that may need
a beam sized by an engineer.

![Summary](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/summary.png)

## Use it

Node.js 20 or later.

```sh
npx archlang-mep plan.arch
```

```
Usage: archlang-mep <plan.arch> [options]

Options:
  -r, --rules <id>       rule set: nz, au, us, cn (default nz)
  -s, --settings <file>  the job's choices as JSON (nz rules; see below)
  -o, --out <dir>        output folder (default ./<plan>-mep)
  -f, --formats <list>   drawing formats, comma-separated: svg,png,pdf,dxf (default all)
```

Try it on the example house:

```sh
git clone https://github.com/bytesCaleb/archlang-mep.git
cd archlang-mep
npm install
npm run example        # writes out/auckland-home/
```

### What the plan needs

archlang-mep reads what a room is for and what stands in it, so write rooms with `uses`
and furnish them (ArchLang's `archlang finish plan.arch` furnishes empty rooms).

- Rooms: `kitchen`, `bath` (or `wc`, `ensuite`), `bedroom`, `living`, `dining`,
  `entry`, `hall`, `laundry`, `garage`, `office`, `storage`.
- Fixtures that get water: `kitchen_sink`, `basin`, `vanity`, `bathtub`, `shower`,
  `wc`, `washer`, `dishwasher`, `laundry_sink`, `bidet`.
- Fixtures that get power of their own: `stove` (oven isolator and rangehood), `fridge`,
  `dishwasher`, `washer`.
- `site { street south }` puts the water toby and the sewer connection on the street side.

See [examples/auckland-home.arch](https://github.com/bytesCaleb/archlang-mep/blob/main/examples/auckland-home.arch).

## Change it for the job

Two things the plan cannot show are yours to set: the choices for the job, in a settings
file, and where some things go, in the plan itself.

### Settings

```json
{
  "hotWater": { "supply": "mains", "pipeSizes": { "basin": 15 } },
  "coldWater": { "main": 25 },
  "drainage": { "connectionDepth": 1200, "foundationDepth": 450 }
}
```

```sh
npx archlang-mep plan.arch --settings job.json
```

Every setting is optional. A misspelt name or a value out of range is refused with what it
takes. A fall between the columns of the G12/G13 tables is sized at the next flatter
column, and a drain flatter than the table lists for its size is made larger. The workbook's
summary lists the settings a job used.

| Setting | Default | What it changes |
| --- | --- | --- |
| `hotWater.supply` | `mains` | `mains` (over 300 kPa), `low` (30 to 120 kPa) or `header-tank` (20 to 30 kPa): the column of G12/AS1 Table 4 the hot pipes come from, and the cylinder's valves |
| `hotWater.maxTemperature` | 50 | 45 for early childhood centres, schools, aged care and hospitals (G12/AS1 6.14.1) |
| `hotWater.temperAll` | false | true for a cylinder with a wetback or solar heating: every fixture takes tempered water |
| `hotWater.pipeSizes` | Table 4 | Larger hot pipes for some fixtures, like `{ "basin": 15 }`; smaller than the table is refused |
| `coldWater.main`, `.spine`, `.branch` | 20, 20, 15 | Cold pipe sizes in mm: the main, runs shared by several outlets, a run to one outlet |
| `waterPipes.route` | `ceiling` | `ceiling` (pipes drop to each outlet) or `floor` (they rise); the plan is the same, the pipe lengths are not |
| `drainage.wasteFall` | 40 | Fall of the waste pipes, 1 in 20 to 1 in 40 |
| `drainage.wcFall` | 40 | Fall of the WC discharge pipe, 1 in 20 to 1 in 60 |
| `drainage.drainFall` | 60 | Fall of the drain, 1 in 20 to 1 in 200. Flatter than 1:60 vents every WC; 1:80 or flatter needs a levelling device |
| `drainage.connectionDepth` | none | Invert depth of the council connection, mm. The drain then takes the steepest even fall that reaches it |
| `drainage.cover` | 500 | Cover over the drain at its head, mm (125 or more) |
| `drainage.drainSize` | 100 | Smallest drain: 80 (wastes only), 100 or 150 mm |
| `drainage.wcPipe` | 100 | WC discharge pipe, 80 or 100 mm |
| `drainage.offset` | 800 | How far out from the walls the drain runs, mm |
| `drainage.foundationDepth` | none | Depth of the foundation's underside, mm, for the trench check (G13/AS2 5.6.1) |

### Placing things yourself

Write any of these in the plan and the design keeps them there and works out the rest:

```
mep hwc at (3950, 6050)      # the hot water cylinder, inside a room
mep toby at (9000, 13000)    # the water toby
mep sewer at (-2600, 2000)   # the council connection
mep gully at (1500, 10500)   # a gully trap: each waste goes to the nearest along the drain
mep org at (5000, 10500)     # the overflow relief gully
```

Gully traps sit on the drain, so one placed off it is drawn on the nearest point and the
report says so. Once the plan places a gully, no others are added.

## Rule sets

| Id | Rules | Setting-out and take-off |
| --- | --- | --- |
| `nz` | Water supply and drainage from the tables in NZBC G12/AS1 and G13/AS1-AS2. Electrical: AS/NZS 3000:2018 with Amendments 1 to 3, with RCDs on the lighting and power circuits; the rest is common practice, not yet checked against the standard or NZBC F7 | Yes |
| `au` | Common Australian practice. Not yet checked against AS/NZS 3000:2018, NCC, AS/NZS 3500 | No |
| `us` | NEC 210.52 and IRC R314 as remembered. Not yet checked against the code text | No |
| `cn` | Socket counts checked against GB 50096-2011 cl. 8.7.6; the rest is common practice | No |

The take-off names New Zealand products and standards (GIB board, SG8 framing, NZS 3604),
which is why it comes with the `nz` rules only.

### How the take-off is worked out

- **Positions** are measured from the drawing, from the inside face of the walls.
- **Heights** (`nz`): switches 1100, power points 300, bench and bathroom points 1100,
  ceiling 2400 mm. The summary sheet lists every height used.
- **Cable**: each circuit runs from the switchboard to its nearest point, then the next, on
  a rectangular route, plus a drop to each wall point and 15 %. The electrician chooses the
  cable, its size and its protection.
- **RCDs** (`nz`): the lighting and power circuits are marked RCD on the circuit schedule
  and in the workbook, 30 mA, as AS/NZS 3000:2018 asks in New Zealand. The oven, cylinder
  and heat pump circuits are left to the electrician.
- **Supply**: cold, hot and tempered pipes run along the walls in the ceiling space, each
  sized for the outlets it serves. The cold main comes in through the outside wall nearest
  the toby, clear of doors, with an isolating valve (G12/AS1 5.5.1), and feeds the cylinder
  and the tempering valve.
- **Hot water** (G12/AS1): fixtures for washing and bathing take tempered water from a
  tempering valve beside the cylinder (50 °C), the kitchen and laundry take it straight from
  the cylinder (60 °C or more). Hot pipes are the Table 4 sizes; cold sizes are assumed.
- **Drainage** (G13/AS1 and AS2): each fixture's discharge units size its pipe and the
  drain at the set falls. Long wastes and WCs that need one get a vent; the main drain gets
  an 80 mm vent; access points go where drains join, at turns and inside the boundary; the
  gully nearest the boundary is the overflow relief gully.
- **Pipe**: measured along the drawn runs plus a drop (or rise) to each outlet, the drop from each
  waste and 10 %, listed by size.
- **Framing**: studs at 600 mm and dwangs at 800 mm centres, top and bottom plates. Lintels
  are listed by opening width for sizing from NZS 3604 or the engineer.
- **Linings**: GIB sheets of 2.88 m² net of openings, Aqualine in wet areas.

On the plumbing sheet, sizes and falls are marked where they differ from the usual ones in
the legend, and the access points carry the drain's depth:

![Plumbing and drainage sheet for the example house](https://raw.githubusercontent.com/bytesCaleb/archlang-mep/main/docs/images/plumbing-sheet.png)

## In your own code

```js
import { readFileSync, writeFileSync } from "node:fs";
import { planServices, takeoffWorkbook } from "archlang-mep";

const src = readFileSync("plan.arch", "utf8");
const settings = JSON.parse(readFileSync("job.json", "utf8")); // optional
const { takeoff, sheets } = planServices(src, { rules: "nz", settings });

for (const sheet of sheets) writeFileSync(sheet.name + ".svg", sheet.result.svg);
writeFileSync("materials.xlsx", takeoffWorkbook(takeoff, { project: "Job 12" }));
```

The drawing elements work with ArchLang's own `compile`:

```js
import { compile } from "@chanmeng666/archlang";
import { servicesPlugins } from "archlang-mep";

const { svg } = compile(src, { plugins: servicesPlugins() });
```

| Statement | Draws |
| --- | --- |
| `mep <symbol> at (x,y) [rot <deg>] [tag "<text>"]` | A symbol: `light`, `downlight`, `switch`, `outlet`, `smoke`, `cold_pt`, `gully` and more (see `SYMBOLS`) |
| `mepline <run> [label "<text>"] { (x,y) (x,y) ... }` | A run: `switching`, `cold`, `hot`, `waste`, `soil`, `drain`, `refrig` |
| `mepnote at (x,y) [bold] [symbol "<symbol>"] [run "<run>"] "<text>"` | A line of legend or note text |
| `mepid at (x,y) from (x,y) "<id>"` | A setting-out number with a leader to its point |

They keep ArchLang's contract for plugins: pure parse, resolve and render, every coordinate
reported for the range checks, a drawing cost, and a transform so they can sit inside a
`place`d component.

## Known limits

- One storey. Points go on walls and ceilings.
- Drain depths assume level ground. Give the council connection's depth so the fall fits it.
- Supply pipes follow the walls on their shortest route; they do not avoid what hangs in the
  ceiling. Drains run round the outside of the house, not under it.
- Labour is not priced.

## Development

```sh
npm test
```

The tests use only the example plans and never reach the network. `extras/` holds the
Python scripts that turn a plan into an IFC model or a Fengmap DXF package; they are not part
of the npm package.

## Licence

MIT. See [LICENSE](https://github.com/bytesCaleb/archlang-mep/blob/main/LICENSE).
