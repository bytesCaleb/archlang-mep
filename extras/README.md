# Extras

Scripts kept with the project but not part of the npm package.

| Script | What it does |
| --- | --- |
| `dump-geometry.mjs <plan.arch> <out.json>` | Writes a plan's rooms, walls, openings and furniture as JSON for the scripts below |
| `to_ifc.py <plan.geometry.json> <out.ifc> [IFC4\|IFC2X3]` | Builds a one-storey IFC model: slab, walls with openings, doors, windows, spaces, furniture boxes |
| `check_ifc.py <file.ifc> <preview.png>` | Validates an IFC file and draws a 3D preview |
| `fengmap_dxf.py <plan.geometry.json> <out-dir> [floor]` | Writes a Fengmap "standard conversion" package: one DXF per floor and `index.xlsx` |
| `render_dxf.py <file.dxf> <out.png>` | Draws a DXF for a quick look |
| `glyph-check.mjs [font] [extra text]` | Finds characters of the Chinese rule set that ArchLang's PNG export draws as empty boxes |

```sh
python3 -m venv .venv
.venv/bin/pip install -r extras/requirements.txt
node extras/dump-geometry.mjs examples/auckland-home.arch out/plan.geometry.json
.venv/bin/python extras/to_ifc.py out/plan.geometry.json out/auckland-home.ifc IFC4
```
