import sys
import ezdxf
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

doc = ezdxf.readfile(sys.argv[1]); msp = doc.modelspace()
COL = {"WALL": "#111111", "WALL-窗": "#1e88e5", "门": "#e53935", "extent": "#43a047", "name": "#ff6f00", "铺位编号-ename": "#00897b"}
fig, ax = plt.subplots(figsize=(11, 9), dpi=140)
for e in msp:
    c = COL.get(e.dxf.layer, "#9e9e9e")
    t = e.dxftype()
    if t == "LWPOLYLINE":
        p = [(q[0], q[1]) for q in e.get_points("xy")]
        if e.closed:
            p.append(p[0])
        lw = 1.6 if e.dxf.layer == "extent" else (0.9 if e.dxf.layer in COL else 0.7)
        ls = "--" if e.dxf.layer not in COL else "-"
        ax.plot([q[0] for q in p], [q[1] for q in p], color=c, lw=lw, ls=ls)
    elif t == "LINE":
        a, b = e.dxf.start, e.dxf.end
        ax.plot([a.x, b.x], [a.y, b.y], color=c, lw=1.2)
    elif t == "TEXT":
        x, y = e.dxf.align_point.x, e.dxf.align_point.y
        ax.text(x, y, e.dxf.text, ha="center", va="center", fontsize=8 if e.dxf.layer == "name" else 6, color=c)
ax.set_aspect("equal"); ax.axis("off")
plt.savefig(sys.argv[2], bbox_inches="tight")

