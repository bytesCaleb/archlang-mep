# From a drawing to a plan

`plan_from_drawing.py` reads a floor-plan drawing (a vector PDF from CAD, a scan, or a phone
photo of a printed sheet) and writes an ArchLang plan, so archlang-mep can lay out the services
for a house that so far exists only on paper. These scripts live in the repository and are not
part of the npm package.

![The example house read from a PDF, a scan and a phone photo](../docs/images/drawing-to-plan.png)

## Use it

Python 3.10 or later and Node.js 20 or later, from a clone of this repository:

```sh
npm install
python3 -m venv .venv
.venv/bin/pip install -r convert/requirements.txt

.venv/bin/python convert/plan_from_drawing.py drawing.pdf out/read.arch --report out/read.json
node convert/finish-plan.mjs out/read.arch out/read.json out/plan.arch
node src/cli.js out/plan.arch
```

`plan_from_drawing.py` writes the rooms, the walls between them, the doors, windows and open
sides, decks, and the wet fixtures it can see. `finish-plan.mjs` hangs each door on the jamb its
swing was drawn from, furnishes the rooms by their use (the services need the sinks, WCs and
cookers) and checks that the plan compiles. Read `out/plan.arch` and put right anything the
drawing left unclear before the services go to the trades.

| Option | |
| --- | --- |
| `--width-mm <mm>` | The building's outside width, when the drawing has neither a scale note nor an overall dimension |
| `--grid <mm>` | Snap dimensions to this step (default 50) |
| `--report <file.json>` | What was found, with warnings: a written area that does not match the room, a space with no name |
| `--debug <folder>` | Images of the walls, rooms and openings that were found |

Everything runs on your machine. Text comes from the PDF itself or, for images, from RapidOCR;
its first run downloads the recognition models (about 31 MB). Nothing else is downloaded and
no drawing is sent anywhere.

### What the drawing needs

- One storey, walls at right angles.
- A name written in each room. The name decides what the room is for (Kitchen, Bath, Bedroom,
  Living, Entry, Laundry, Garage...); a space with no name becomes storage.
- The scale: a scale note such as `1:100` on a PDF at paper size, or the overall dimension
  written outside the walls. Otherwise pass `--width-mm`.
- Walls drawn as the thickest lines, doors with a leaf and a swing.

## How well it reads

Tested on the example house, drawn by ArchLang and then photographed in simulation:

| Drawing | Plan items | Electrical points | Plumbing points | Material lines |
| --- | --- | --- | --- | --- |
| Vector PDF, 1:100 | 36 of 36 | 71 of 71 | 17 of 17 | 63 of 63 |
| Scan, 300 dpi, no scale note | 36 of 36 | 71 of 71 | 17 of 17 | 63 of 63 |
| Phone photo: sheet askew on a desk, uneven light, a little soft | 31 of 38 | 50 of 71 | 7 of 17 | 41 of 71 |

"Plan items" are rooms, wall thicknesses, doors with their hinge and swing, windows, openings,
decks and wet fixtures, each within 50 mm. From the photo every room, hinged door, window and the
deck came through; the 2.4 m sliding door, the cooktop, the benchtop and the fridge did not, and
the bath came out too large. Drawings from other CAD programs, hand drawings and council scans
have not been tried yet.

To run the same check:

```sh
node convert/make-test-drawings.mjs examples/auckland-home.arch out/drawings
.venv/bin/python convert/simulate_photo.py out/drawings/plan.png out/drawings/photo.jpg
.venv/bin/python convert/plan_from_drawing.py out/drawings/photo.jpg out/photo-read.arch --report out/photo.json
node convert/finish-plan.mjs out/photo-read.arch out/photo.json out/photo.arch
node convert/compare.mjs examples/auckland-home.arch out/photo.arch
node convert/compare-services.mjs examples/auckland-home.arch out/photo.arch
```

| Script | What it does |
| --- | --- |
| `plan_from_drawing.py <drawing> <out.arch>` | Reads a PDF, PNG or JPEG drawing into a plan |
| `finish-plan.mjs <read.arch> <report.json> <out.arch>` | Hangs the doors, furnishes the rooms, checks the plan compiles |
| `make-test-drawings.mjs <plan.arch> <out-dir>` | Draws a plan as `plan.pdf` and a 300 dpi `plan.png` |
| `simulate_photo.py <drawing.png> <photo.jpg>` | Makes a phone-photo-like picture of a drawing (the same picture every time) |
| `compare.mjs <original.arch> <read.arch>` | Compares a plan read from a drawing with the plan the drawing was made from |
| `compare-services.mjs <original.arch> <read.arch>` | Compares the setting-out schedules and materials the two plans give |
