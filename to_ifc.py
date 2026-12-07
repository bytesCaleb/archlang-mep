"""Build an IFC model from an ArchLang plan's geometry dump.

    python to_ifc.py <plan.geometry.json> <out.ifc> [IFC4|IFC2X3]

One storey: floor slab, walls with real openings, doors, windows, named spaces and
simple furniture boxes. Plan millimetres (y down) become IFC metres (y up).
"""
import json
import importlib
import math
import sys

import numpy as np
import ifcopenshell
import ifcopenshell.api as api
from ifcopenshell.util.shape_builder import ShapeBuilder

for _mod in ("project", "root", "unit", "context", "aggregate", "spatial", "geometry", "feature", "pset", "style", "owner", "owner.settings"):
    importlib.import_module("ifcopenshell.api." + _mod)

geo = json.load(open(sys.argv[1]))
out_path = sys.argv[2]
version = sys.argv[3] if len(sys.argv) > 3 else "IFC4"
IFC4 = version != "IFC2X3"
MM = 0.001
SPACE_HEIGHT = 2.7

model = api.project.create_file(version=version)
if not IFC4:
    # IFC2X3 requires owner history on every rooted entity: a neutral author and application.
    person = api.owner.add_person(model, identification="author", family_name="Author", given_name="")
    organisation = api.owner.add_organisation(model, identification="archlang-services", name="ArchLang services prototype")
    user = api.owner.add_person_and_organisation(model, person=person, organisation=organisation)
    application = api.owner.add_application(model)
    api.owner.settings.get_user = lambda f: user
    api.owner.settings.get_application = lambda f: application
project = api.root.create_entity(model, ifc_class="IfcProject", name=geo["project"])
units = [api.unit.add_si_unit(model, unit_type=t) for t in ("LENGTHUNIT", "AREAUNIT", "VOLUMEUNIT", "PLANEANGLEUNIT")]
api.unit.assign_unit(model, units=units)
model3d = api.context.add_context(model, context_type="Model")
body = api.context.add_context(model, context_type="Model", context_identifier="Body", target_view="MODEL_VIEW", parent=model3d)

site = api.root.create_entity(model, ifc_class="IfcSite", name="Site")
building = api.root.create_entity(model, ifc_class="IfcBuilding", name=geo["project"])
storey = api.root.create_entity(model, ifc_class="IfcBuildingStorey", name="Ground floor")
storey.Elevation = 0.0
api.aggregate.assign_object(model, products=[site], relating_object=project)
api.aggregate.assign_object(model, products=[building], relating_object=site)
api.aggregate.assign_object(model, products=[storey], relating_object=building)
for p in (site, building, storey):
    api.geometry.edit_object_placement(model, product=p, matrix=np.eye(4))

builder = ShapeBuilder(model)


def colour_style(name, rgb, transparency=0.0):
    # IfcSurfaceStyleRendering carries colour and transparency in both IFC2X3 and IFC4.
    style = api.style.add_style(model, name=name)
    api.style.add_surface_style(
        model,
        style=style,
        ifc_class="IfcSurfaceStyleRendering",
        attributes={
            "SurfaceColour": {"Name": None, "Red": rgb[0], "Green": rgb[1], "Blue": rgb[2]},
            "Transparency": transparency,
            "ReflectanceMethod": "NOTDEFINED",
        },
    )
    return style


STYLES = {
    "wall": colour_style("Wall", (0.93, 0.92, 0.90)),
    "slab": colour_style("Floor", (0.80, 0.74, 0.64)),
    "door": colour_style("Door", (0.55, 0.38, 0.24)),
    "window": colour_style("Glass", (0.62, 0.80, 0.92), 0.5),
    "space": colour_style("Room", (0.98, 0.97, 0.94), 0.85),
    "furniture": colour_style("Furniture", (0.70, 0.66, 0.60)),
    "sanitary": colour_style("Sanitary", (0.96, 0.97, 0.98)),
    "appliance": colour_style("Appliance", (0.78, 0.80, 0.82)),
}


def matrix(x, y, z=0.0, angle=0.0):
    m = np.eye(4)
    c, s = math.cos(angle), math.sin(angle)
    m[:3, :3] = [[c, -s, 0], [s, c, 0], [0, 0, 1]]
    m[:3, 3] = [x, y, z]
    return m


def box(x0, y0, w, d, h, z0=0.0, style=None):
    """A box in the product's local frame: footprint from (x0, y0), size w x d, from z0 up h."""
    rect = builder.rectangle(size=(w, d), position=(x0, y0))
    solid = builder.extrude(builder.profile(rect), magnitude=h, position=(0.0, 0.0, z0))
    rep = builder.get_representation(body, [solid])
    if style is not None:
        api.style.assign_representation_styles(model, shape_representation=rep, styles=[style])
    return rep


def product(ifc_class, name, rep, m, predefined=None):
    el = api.root.create_entity(model, ifc_class=ifc_class, name=name, predefined_type=predefined)
    api.geometry.edit_object_placement(model, product=el, matrix=m)
    api.geometry.assign_representation(model, product=el, representation=rep)
    return el


def ifc_pt(p):
    return (p["x"] * MM, -p["y"] * MM)


contained = []
counts = {"walls": 0, "openings": 0, "doors": 0, "windows": 0, "spaces": 0, "furniture": 0}

# ---- walls, cut by their openings and filled with doors and windows ---------------
doors = {d["id"]: d for d in geo["doors"]}
windows = {w["id"]: w for w in geo["windows"]}
for w in geo["walls"]:
    pts = w["points"]
    segs = [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
    if w["closed"]:
        segs.append((pts[-1], pts[0]))
    t = w["thickness"] * MM
    height = w["height"] * MM
    for i, (a, b) in enumerate(segs):
        ax, ay = ifc_pt(a)
        bx, by = ifc_pt(b)
        length = math.hypot(bx - ax, by - ay)
        if length < 1e-6:
            continue
        angle = math.atan2(by - ay, bx - ax)
        m = matrix(ax, ay, 0.0, angle)
        ext = t / 2
        exterior = w["category"] == "exterior"
        name = ("Exterior wall" if exterior else "Interior wall") + " " + w["id"] + ("" if len(segs) == 1 else "-" + str(i + 1))
        wall = product("IfcWall", name, box(-ext, -t / 2, length + 2 * ext, t, height, style=STYLES["wall"]), m)
        pset = api.pset.add_pset(model, product=wall, name="Pset_WallCommon")
        api.pset.edit_pset(model, pset=pset, properties={"IsExternal": exterior})
        contained.append(wall)
        counts["walls"] += 1
        ux, uy = (bx - ax) / length, (by - ay) / length
        for o in w["openings"]:
            ox, oy = ifc_pt(o["at"])
            s = (ox - ax) * ux + (oy - ay) * uy
            off = abs(-(ox - ax) * uy + (oy - ay) * ux)
            if off > 0.01 or s < -0.01 or s > length + 0.01:
                continue
            width = o["width"] * MM
            sill = o["sill"] * MM
            head = min(o["head"] * MM, height)
            opening = product("IfcOpeningElement", "Opening " + o["owner"], box(s - width / 2, -t / 2 - 0.05, width, t + 0.1, head - sill, z0=sill), m)
            api.feature.add_feature(model, feature=opening, element=wall)
            counts["openings"] += 1
            if o["owner"] in doors:
                d = doors[o["owner"]]
                panel = box(s - width / 2, -0.025, width, 0.05, head - sill, z0=sill, style=STYLES["door"])
                door = product("IfcDoor", "Door " + d["id"], panel, m)
                door.OverallWidth = width
                door.OverallHeight = head - sill
                if IFC4:
                    door.PredefinedType = "DOOR"
                    door.OperationType = "SLIDING_TO_LEFT" if d["kind"] in ("sliding", "pocket", "glazed_sliding") else "SINGLE_SWING_LEFT"
                api.feature.add_filling(model, opening=opening, element=door)
                contained.append(door)
                counts["doors"] += 1
            elif o["owner"] in windows:
                glass = box(s - width / 2, -0.025, width, 0.05, head - sill, z0=sill, style=STYLES["window"])
                win = product("IfcWindow", "Window " + o["owner"], glass, m)
                win.OverallWidth = width
                win.OverallHeight = head - sill
                if IFC4:
                    win.PredefinedType = "WINDOW"
                api.feature.add_filling(model, opening=opening, element=win)
                contained.append(win)
                counts["windows"] += 1

# ---- floor slab under the whole house ------------------------------------------------
xs = [r["rect"]["x"] for r in geo["rooms"]] + [r["rect"]["x"] + r["rect"]["w"] for r in geo["rooms"]]
ys = [r["rect"]["y"] for r in geo["rooms"]] + [r["rect"]["y"] + r["rect"]["h"] for r in geo["rooms"]]
ext_t = max([w["thickness"] for w in geo["walls"] if w["category"] == "exterior"] or [200]) / 2
x0, x1 = (min(xs) - ext_t) * MM, (max(xs) + ext_t) * MM
y0, y1 = -(max(ys) + ext_t) * MM, -(min(ys) - ext_t) * MM
slab = product("IfcSlab", "Ground floor slab", box(x0, y0, x1 - x0, y1 - y0, 0.15, z0=-0.15, style=STYLES["slab"]), matrix(0, 0), predefined="FLOOR")
contained.append(slab)

# ---- rooms as spaces, inset to the inner faces of their walls --------------------------
spaces = []
for r in geo["rooms"]:
    i = r["inner"]
    rep = box(i["x"] * MM, -(i["y"] + i["h"]) * MM, i["w"] * MM, i["h"] * MM, SPACE_HEIGHT, style=STYLES["space"])
    space = product("IfcSpace", r["label"], rep, matrix(0, 0), predefined="INTERNAL" if IFC4 else None)
    space.LongName = r["label"]
    space.Description = ", ".join(r["uses"])
    if not IFC4:
        space.InteriorOrExteriorSpace = "INTERNAL"
    spaces.append(space)
    counts["spaces"] += 1
api.aggregate.assign_object(model, products=spaces, relating_object=storey)

# ---- furniture and fixtures as simple boxes ------------------------------------------
HEIGHTS = {
    "bed": 0.55, "double_bed": 0.55, "bunk_bed": 1.6, "sofa": 0.85, "sofa_l": 0.85, "coffee_table": 0.45,
    "dining_table": 0.75, "table": 0.75, "chair": 0.9, "wardrobe": 2.1, "bookshelf": 1.8, "counter": 0.9,
    "kitchen_sink": 0.9, "stove": 0.9, "fridge": 1.8, "dishwasher": 0.85, "washer": 0.85, "dryer": 0.85,
    "wc": 0.8, "basin": 0.85, "vanity": 0.85, "bathtub": 0.55, "shower": 0.1, "nightstand": 0.55, "desk": 0.75,
}
SANITARY = {"wc": "WCSEAT", "basin": "WASHHANDBASIN", "vanity": "WASHHANDBASIN", "bathtub": "BATH", "kitchen_sink": "SINK", "shower": "SHOWER"}
APPLIANCE = {"fridge": "FRIDGE_FREEZER", "stove": "ELECTRICCOOKER", "dishwasher": "DISHWASHER", "washer": "WASHINGMACHINE", "dryer": "TUMBLEDRYER"}
for f in geo["furniture"]:
    h = HEIGHTS.get(f["category"], 0.8)
    cat = f["category"]
    if cat in SANITARY:
        cls, pre = ("IfcSanitaryTerminal", SANITARY[cat]) if IFC4 else ("IfcFlowTerminal", None)
        style = STYLES["sanitary"]
    elif cat in APPLIANCE:
        cls, pre = ("IfcElectricAppliance", APPLIANCE[cat]) if IFC4 else ("IfcFlowTerminal", None)
        style = STYLES["appliance"]
    else:
        cls, pre = ("IfcFurniture", None) if IFC4 else ("IfcFurnishingElement", None)
        style = STYLES["furniture"]
    rep = box(f["x"] * MM, -(f["y"] + f["h"]) * MM, f["w"] * MM, f["h"] * MM, h, style=style)
    el = product(cls, cat.replace("_", " ").capitalize(), rep, matrix(0, 0), predefined=pre)
    el.ObjectType = cat
    contained.append(el)
    counts["furniture"] += 1

api.spatial.assign_container(model, products=contained, relating_structure=storey)
if not IFC4:
    # A few relationships are created without owner history; IFC2X3 requires it everywhere.
    for el in model.by_type("IfcRoot"):
        if el.OwnerHistory is None:
            el.OwnerHistory = project.OwnerHistory
model.write(out_path)
print(json.dumps({"file": out_path, "schema": model.schema, **counts}))

