"""Write a floor plan as a Fengmap "standard conversion" package: one DXF per floor plus
index.xlsx, zipped at the top level.

    python fengmap_dxf.py <plan.geometry.json> <out-dir> [floor-name]

Follows the layer scheme of Fengmap's Sample.zip (millimetres, 1:1):
  WALL            wall outlines (both faces), cut at doors and openings
  WALL-窗          window pieces of wall
  extent          floor outline
  <category>      one closed polyline per room; the layer name is the room's category
  name            room name text
  铺位编号-ename    room number text
  门               door reference lines (not converted)
"""
import json
import math
import sys
import zipfile
from pathlib import Path

import ezdxf
import openpyxl
from ezdxf import bbox as dxf_bbox, zoom
from ezdxf.enums import TextEntityAlignment
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

geo = json.load(open(sys.argv[1]))
out_dir = Path(sys.argv[2])
floor = sys.argv[3] if len(sys.argv) > 3 else "F1"
out_dir.mkdir(parents=True, exist_ok=True)

# Room category per use; English names in the style of the sample's room layers.
CATEGORY = {
    "bedroom": "bedroom", "living": "living room", "dining": "living room", "kitchen": "kitchen",
    "bath": "washroom", "wc": "washroom", "hall": "corridor", "circulation": "corridor",
    "entry": "entrance", "office": "office", "storage": "storage", "utility": "laundry",
    "laundry": "laundry", "garage": "garage",
}

ys = [r["rect"]["y"] + r["rect"]["h"] for r in geo["rooms"]]
Y_TOP = max(ys)
OFFSET = 10000.0  # keep every coordinate positive, as the sample does


def P(x, y):
    """Plan millimetres (y down) to drawing millimetres (y up)."""
    return (x + OFFSET, (Y_TOP - y) + OFFSET)


doc = ezdxf.new("R2013", setup=True)
doc.header["$INSUNITS"] = 4  # millimetres
msp = doc.modelspace()
for name, colour in [("WALL", 7), ("WALL-窗", 4), ("extent", 3), ("name", 2), ("铺位编号-ename", 6), ("门", 1)]:
    doc.layers.add(name, color=colour)


def add_ring(coords, layer):
    pts = list(coords)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts = pts[:-1]
    msp.add_lwpolyline([(round(x, 1), round(y, 1)) for x, y in pts], close=True, dxfattribs={"layer": layer})


def add_polygon(poly, layer):
    polys = [poly] if poly.geom_type == "Polygon" else list(poly.geoms)
    for p in polys:
        add_ring(p.exterior.coords, layer)
        for hole in p.interiors:
            add_ring(hole.coords, layer)


# ---- walls: rectangles between openings, unioned into clean outlines -----------------
wall_pieces, window_pieces, door_marks = [], [], []
for w in geo["walls"]:
    pts = w["points"]
    segs = [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    if w["closed"]:
        segs.append((pts[-1], pts[0]))
    t = w["thickness"]
    for a, b in segs:
        ax, ay = P(a["x"], a["y"])
        bx, by = P(b["x"], b["y"])
        length = math.hypot(bx - ax, by - ay)
        if length < 1:
            continue
        ux, uy = (bx - ax) / length, (by - ay) / length
        nx, ny = -uy, ux
        cuts, glass = [], []
        for o in w["openings"]:
            ox, oy = P(o["at"]["x"], o["at"]["y"])
            s = (ox - ax) * ux + (oy - ay) * uy
            off = abs((ox - ax) * nx + (oy - ay) * ny)
            if off > 5 or s < -5 or s > length + 5:
                continue
            span = (s - o["width"] / 2, s + o["width"] / 2)
            (glass if o["kind"] == "window" else cuts).append(span)
            if o["kind"] == "door":
                door_marks.append(((ax + ux * span[0], ay + uy * span[0]), (ax + ux * span[1], ay + uy * span[1])))
        # Solid stretches: the run, extended by half a thickness at each end so corners
        # close, minus doors and openings (full height) and windows (drawn on their own layer).
        stretches = [(-t / 2, length + t / 2)]
        for lo, hi in sorted(cuts + glass):
            nxt = []
            for s0, s1 in stretches:
                if hi <= s0 or lo >= s1:
                    nxt.append((s0, s1))
                    continue
                if lo > s0:
                    nxt.append((s0, lo))
                if hi < s1:
                    nxt.append((hi, s1))
            stretches = nxt

        def rect(s0, s1):
            return Polygon([
                (ax + ux * s0 + nx * t / 2, ay + uy * s0 + ny * t / 2),
                (ax + ux * s1 + nx * t / 2, ay + uy * s1 + ny * t / 2),
                (ax + ux * s1 - nx * t / 2, ay + uy * s1 - ny * t / 2),
                (ax + ux * s0 - nx * t / 2, ay + uy * s0 - ny * t / 2),
            ])

        wall_pieces += [rect(s0, s1) for s0, s1 in stretches if s1 - s0 > 1]
        window_pieces += [rect(lo, hi) for lo, hi in glass]

walls = unary_union(wall_pieces).buffer(0)
for piece in window_pieces:
    walls = walls.difference(piece)
add_polygon(walls, "WALL")
for piece in window_pieces:
    add_ring(piece.exterior.coords, "WALL-窗")
for a, b in door_marks:
    msp.add_line(a, b, dxfattribs={"layer": "门"})

# ---- floor outline: every room, out to the outer face of the exterior wall -------------
ext_half = max([w["thickness"] for w in geo["walls"] if w["category"] == "exterior"] or [200]) / 2
rooms_poly = unary_union([box(*P(r["rect"]["x"], r["rect"]["y"] + r["rect"]["h"]), *P(r["rect"]["x"] + r["rect"]["w"], r["rect"]["y"])) for r in geo["rooms"]])
add_polygon(rooms_poly.buffer(ext_half, join_style="mitre"), "extent")

# ---- rooms, names and numbers -----------------------------------------------------------
summary = []
for i, r in enumerate(geo["rooms"], start=1):
    use = next((u for u in r["uses"] if u in CATEGORY), None)
    layer = CATEGORY.get(use, "room")
    if layer not in doc.layers:
        doc.layers.add(layer, color=5)
    x, y, w, h = r["rect"]["x"], r["rect"]["y"], r["rect"]["w"], r["rect"]["h"]
    corners = [P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)]
    add_ring(corners, layer)
    cx, cy = P(x + w / 2, y + h / 2)
    number = floor + "-" + str(i).zfill(2)
    msp.add_text(r["label"], height=350, dxfattribs={"layer": "name"}).set_placement((cx, cy + 250), align=TextEntityAlignment.MIDDLE_CENTER)
    msp.add_text(number, height=250, dxfattribs={"layer": "铺位编号-ename"}).set_placement((cx, cy - 300), align=TextEntityAlignment.MIDDLE_CENTER)
    summary.append({"number": number, "name": r["label"], "layer": layer})

dxf_name = floor + ".dxf"
# Some readers frame the drawing from the header extents and the active view, which
# ezdxf leaves unset unless asked.
ext = dxf_bbox.extents(msp)
msp.reset_extents((ext.extmin.x, ext.extmin.y, 0), (ext.extmax.x, ext.extmax.y, 0))
zoom.extents(msp)
doc.saveas(out_dir / dxf_name)

# ---- index.xlsx and the zip ---------------------------------------------------------------
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "Sheet1"
ws.append(["顺序号", "文件名", "楼层名"])
ws.append([1, dxf_name, floor])
wb.save(out_dir / "index.xlsx")
zip_path = out_dir / "fengmap-upload.zip"
with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(out_dir / dxf_name, dxf_name)
    z.write(out_dir / "index.xlsx", "index.xlsx")

print(json.dumps({"dxf": str(out_dir / dxf_name), "zip": str(zip_path), "wall_outlines": len(list(walls.geoms)) if walls.geom_type != "Polygon" else 1, "windows": len(window_pieces), "doors": len(door_marks), "rooms": summary}, ensure_ascii=False, indent=1))

