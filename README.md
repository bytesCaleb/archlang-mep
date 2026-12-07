# archlang-mep

Preliminary electrical and plumbing sheets, setting-out schedules and a material take-off
for [ArchLang](https://github.com/ChanMeng666/archlang) floor plans.

Give it a floor plan. It lays out lights, switches, power points, smoke alarms and the hot,
cold and waste points, then draws the services sheets. With the New Zealand rules it also
numbers every point on a setting-out sheet, lists where each one goes, and counts the
materials for the electrician, the plumber and the builder.

> **Preliminary, for discussion with the trades.** This is not a design and not a compliance
> check. Electrical and plumbing work must be designed, done and certified by licensed
> tradespeople. The rules are common practice and have not been checked against the
> standards. archlang-mep is not part of ArchLang and is not reviewed by its maintainers.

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

### Starting from a drawing

No ArchLang plan yet, only a PDF, a scan or a photo of the floor plan? The scripts in
[convert/](https://github.com/bytesCaleb/archlang-mep/tree/main/convert) read the drawing into a
plan: rooms, walls, doors, windows and wet fixtures. A PDF from CAD or a clean scan comes
through whole; a phone photo needs a few things put right by hand. They need Python and run
entirely on your machine.

## Rule sets

| Id | Rules | Setting-out and take-off |
| --- | --- | --- |
| `nz` | Common New Zealand practice. Not yet checked against AS/NZS 3000, NZBC F7, G12, G13 | Yes |
| `au` | Common Australian practice. Not yet checked against AS/NZS 3000, NCC, AS/NZS 3500 | No |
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
- **Pipe**: measured along the drawn runs plus a rise to each outlet and 10 %. The 20 mm main
  and 16 mm branches are assumptions.
- **Framing**: studs at 600 mm and dwangs at 800 mm centres, top and bottom plates. Lintels
  are listed by opening width for sizing from NZS 3604 or the engineer.
- **Linings**: GIB sheets of 2.88 m² net of openings, Aqualine in wet areas.

## In your own code

```js
import { readFileSync, writeFileSync } from "node:fs";
import { planServices, takeoffWorkbook } from "archlang-mep";

const src = readFileSync("plan.arch", "utf8");
const { takeoff, sheets } = planServices(src, { rules: "nz" });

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

- One storey. Points go on walls and ceilings; there is no roof space or underfloor routing.
- Chinese labels in PNG: ArchLang 1.72.0 and earlier draw a few characters (器, 具, ：, ；) as
  empty boxes. The fix is in ArchLang and waits for its next release; SVG and PDF are fine.
- Labour is not priced.

## Development

```sh
npm test
```

The tests use only the example plans and never reach the network. `convert/` reads drawings
into plans and `extras/` holds the Python scripts that turn a plan into an IFC model or a
Fengmap DXF package; neither is part of the npm package.

## Licence

MIT. See [LICENSE](https://github.com/bytesCaleb/archlang-mep/blob/main/LICENSE).
