"""Check an IFC file: schema validation, geometry for every product, and a 3D preview image.

    python check_ifc.py <file.ifc> <preview.png>
"""
import json
import logging
import sys

import numpy as np
import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.validate
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

path, preview = sys.argv[1], sys.argv[2]
f = ifcopenshell.open(path)

logger = ifcopenshell.validate.json_logger()
ifcopenshell.validate.validate(f, logger, express_rules=False)
problems = logger.statements

settings = ifcopenshell.geom.settings()
settings.set("use-world-coords", True)
COLOURS = {
    "IfcWall": "#ebe8e2", "IfcSlab": "#cdbfa6", "IfcDoor": "#8c613d", "IfcWindow": "#9ecde9",
    "IfcFurniture": "#b3a999", "IfcSanitaryTerminal": "#f4f6f8", "IfcElectricAppliance": "#c7ccd1",
    "IfcFurnishingElement": "#b3a999", "IfcFlowTerminal": "#e3e6e9",
}
built, failed, polys, cols = 0, [], [], []
for el in f.by_type("IfcProduct"):
    if not el.Representation or el.is_a("IfcOpeningElement"):
        continue
    try:
        shape = ifcopenshell.geom.create_shape(settings, el)
    except Exception as e:  # noqa: BLE001 - report every product that will not build
        failed.append((el.is_a(), el.Name, str(e)[:80]))
        continue
    built += 1
    if el.is_a("IfcSpace"):
        continue
    v = np.array(shape.geometry.verts).reshape(-1, 3)
    for tri in np.array(shape.geometry.faces).reshape(-1, 3):
        polys.append(v[tri])
        cols.append(COLOURS.get(el.is_a(), "#bbbbbb"))

fig = plt.figure(figsize=(12, 9), dpi=150)
ax = fig.add_subplot(projection="3d")
ax.add_collection3d(Poly3DCollection(polys, facecolors=cols, edgecolors="#00000022", linewidths=0.15))
allv = np.vstack(polys)
mn, mx = allv.min(0), allv.max(0)
ax.set_xlim(mn[0], mx[0]); ax.set_ylim(mn[1], mx[1]); ax.set_zlim(0, max(mx[0] - mn[0], mx[1] - mn[1]) * 0.6)
ax.set_box_aspect((mx[0] - mn[0], mx[1] - mn[1], max(mx[0] - mn[0], mx[1] - mn[1]) * 0.6))
ax.view_init(elev=42, azim=-60)
ax.set_axis_off()
plt.tight_layout()
plt.savefig(preview, bbox_inches="tight", pad_inches=0.05)

storeys = [s.Name for s in f.by_type("IfcBuildingStorey")]
spaces = [s.Name for s in f.by_type("IfcSpace")]
print(json.dumps({
    "schema": f.schema,
    "validation_problems": len(problems),
    "first_problems": [str(p.get("message", p))[:160] for p in problems[:5]],
    "geometry_built": built,
    "geometry_failed": failed,
    "storeys": storeys,
    "spaces": spaces,
    "units": [u.Name for u in f.by_type("IfcSIUnit")],
}, ensure_ascii=False, indent=1))

