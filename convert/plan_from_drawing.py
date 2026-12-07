#!/usr/bin/env python3
"""Turn a floor-plan drawing (a vector PDF, a scan or a phone photo) into an ArchLang plan.

    python convert/plan_from_drawing.py <drawing.pdf|.png|.jpg> <out.arch> [options]

It finds the walls, the rooms between them, the names written in the rooms, and the doors,
windows and openings in the walls; works out the scale from the drawing's scale note or its
overall dimension; and writes rooms on the wall centrelines with `walls from rooms`, so
ArchLang can redraw the plan and archlang-mep can lay out the services.

Single storey, walls at right angles. Everything runs locally: text comes from the PDF itself
or from a local OCR model, and nothing is sent anywhere.
"""
import argparse
import json
import math
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

WORK_LONG_SIDE = 3300  # px: an A3 sheet at about 200 dpi
PDF_DPI = 200


# ---------------------------------------------------------------------------- text
@dataclass
class Text:
    s: str
    x0: float
    y0: float
    x1: float
    y1: float
    conf: float = 1.0

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2

    @property
    def vertical(self):
        return (self.y1 - self.y0) > 1.3 * (self.x1 - self.x0)


AREA_RE = re.compile(r"^(\d+(?:[.,]\d+)?)\s*(?:m\s*[²2]|㎡|平方米|平米)$", re.I)
NUMBER_RE = re.compile(r"^\d{3,6}$")
SCALE_RE = re.compile(r"\b1\s*[:：]\s*(\d{1,4})\b")

# Room names to ArchLang uses, English and Chinese. First match wins.
USES = [
    (r"ensuite|en-suite|bath|shower|toilet|\bwc\b|powder|卫生间|浴室|洗手间|厕所|主卫|次卫|卫", ["bath"]),
    (r"kitchen|kitchenette|厨房|厨", ["kitchen"]),
    (r"bed|master|guest|卧室|主卧|次卧|客卧|儿童房|卧", ["bedroom"]),
    (r"living|lounge|family|sitting|客厅|起居", ["living"]),
    (r"dining|餐厅|饭厅", ["dining"]),
    (r"entry|entrance|foyer|lobby|门厅|玄关|入口", ["entry"]),
    (r"hall|corridor|passage|landing|走廊|过道|走道", ["hall", "circulation"]),
    (r"laundry|utility|洗衣|家务", ["utility"]),
    (r"garage|carport|车库", ["garage"]),
    (r"office|study|den|书房|办公", ["office"]),
    (r"store|storage|closet|robe|pantry|linen|储藏|储物|衣帽", ["storage"]),
]
OUTDOOR = re.compile(r"deck|patio|terrace|balcony|garden|lawn|courtyard|露台|阳台|花园|庭院|平台", re.I)


def uses_for(name):
    found = []
    for pattern, uses in USES:
        if re.search(pattern, name, re.I):
            for u in uses:
                if u not in found:
                    found.append(u)
    # "Living / Dining" is both; a bath name settles it alone.
    if "bath" in found:
        return ["bath"]
    return found or ["living"]


# ---------------------------------------------------------------------------- loading
@dataclass
class Sheet:
    img: np.ndarray  # RGB
    texts: list
    source: str  # "pdf", "pdf-scan", "image" or "photo"
    paper_mm_per_px: float = None  # known only for a PDF at true paper size
    notes: list = field(default_factory=list)


def resize_long(img, long_side):
    h, w = img.shape[:2]
    s = long_side / max(h, w)
    if abs(s - 1) < 0.02:
        return img, 1.0
    return cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC), s


def order_quad(pts):
    s = pts.sum(1)
    d = np.diff(pts, axis=1).ravel()
    return np.array([pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]], np.float32)


def rectify(img):
    """Find the sheet in a photo and flatten it to a rectangle. Returns (img, changed)."""
    h, w = img.shape[:2]
    s = 1000 / max(h, w)
    small = cv2.resize(img, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY), (5, 5), 0)
    _, m = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return img, False
    c = max(cnts, key=cv2.contourArea)
    share = cv2.contourArea(c) / (small.shape[0] * small.shape[1])
    if share < 0.2 or share > 0.96:
        return img, False
    quad = cv2.approxPolyDP(c, 0.02 * cv2.arcLength(c, True), True)
    if len(quad) != 4:
        quad = cv2.boxPoints(cv2.minAreaRect(c))
    src = order_quad(quad.reshape(4, 2).astype(np.float32) / s)
    tl, tr, br, bl = src
    W = max(np.linalg.norm(tr - tl), np.linalg.norm(br - bl))
    H = max(np.linalg.norm(bl - tl), np.linalg.norm(br - tr))
    # A sheet close to the ISO proportion is taken to be one.
    r = max(W, H) / min(W, H)
    if abs(r / math.sqrt(2) - 1) < 0.08:
        if W >= H:
            H = W / math.sqrt(2)
        else:
            W = H / math.sqrt(2)
    k = WORK_LONG_SIDE / max(W, H)
    W, H = round(W * k), round(H * k)
    M = cv2.getPerspectiveTransform(src, np.array([[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], np.float32))
    return cv2.warpPerspective(img, M, (W, H), flags=cv2.INTER_CUBIC, borderValue=(255, 255, 255)), True


def flatten_light(img):
    """Divide out uneven lighting so the paper reads white everywhere."""
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    k = (min(img.shape[:2]) // 30) | 1
    bg = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    bg = cv2.GaussianBlur(bg, (k, k), 0).astype(np.float32)
    out = img.astype(np.float32) * (255.0 / np.maximum(bg, 1))[..., None]
    return np.clip(out, 0, 255).astype(np.uint8)


_OCR = None


def ocr(img):
    global _OCR
    from rapidocr import RapidOCR

    if _OCR is None:
        _OCR = RapidOCR()
    res = _OCR(cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
    texts = []
    if res.boxes is None:
        return texts
    for box, s, sc in zip(res.boxes, res.txts, res.scores):
        xs = [p[0] for p in box]
        ys = [p[1] for p in box]
        texts.append(Text(str(s).strip(), min(xs), min(ys), max(xs), max(ys), float(sc)))
    return texts


def load(path):
    path = Path(path)
    if path.suffix.lower() == ".pdf":
        import pymupdf

        page = pymupdf.open(path)[0]
        pix = page.get_pixmap(dpi=PDF_DPI, alpha=False)
        img = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width, pix.n)[:, :, :3].copy()
        k = PDF_DPI / 72
        texts = []
        for b in page.get_text("dict")["blocks"]:
            for line in b.get("lines", []):
                s = "".join(sp["text"] for sp in line["spans"]).strip()
                if s:
                    x0, y0, x1, y1 = line["bbox"]
                    texts.append(Text(s, x0 * k, y0 * k, x1 * k, y1 * k))
        if texts:
            return Sheet(img, texts, "pdf", 25.4 / PDF_DPI)
        # A scanned PDF: an image inside a page; read its text as for a photo.
        img, _ = resize_long(img, WORK_LONG_SIDE)
        return Sheet(img, ocr(img), "pdf-scan")
    from PIL import Image, ImageOps

    img = np.asarray(ImageOps.exif_transpose(Image.open(path)).convert("RGB")).copy()
    img, photo = rectify(img)
    # Resampling fades thin lines; only bring a picture far from the working size to it.
    if photo or not (0.6 * WORK_LONG_SIDE <= max(img.shape[:2]) <= 1.6 * WORK_LONG_SIDE):
        img, _ = resize_long(img, WORK_LONG_SIDE)
    if photo:
        img = flatten_light(img)
    return Sheet(img, ocr(img), "photo" if photo else "image")


# ---------------------------------------------------------------------------- masks
def masks(img, k=5, texts=()):
    """gray, chroma, barrier (every neutral line) and wall (ink thick enough to be a wall)."""
    rgb = img.astype(np.int16)
    gray = rgb.mean(axis=2)
    chroma = rgb.max(axis=2) - rgb.min(axis=2)
    paper = float(np.percentile(gray, 85))
    # Coloured ink (dimensions, glazing, gridlines) bounds nothing. A photo washes colours
    # out, so what counts as coloured follows the most colourful ink on the sheet.
    vivid = float(np.percentile(chroma[gray < paper - 12], 99)) if (gray < paper - 12).any() else 100.0
    barrier = ((gray < min(236, paper - 12)) & (chroma < np.clip(0.4 * vivid, 15, 45))).astype(np.uint8)
    wall = cv2.morphologyEx(barrier, cv2.MORPH_OPEN, np.ones((k, k), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(wall, connectivity=8)
    # How thick each piece is at its thickest: a wall spans its whole thickness, a sliding
    # panel or a door leaf caught on a line does not.
    dist = cv2.distanceTransform(wall, cv2.DIST_L2, 3)
    thick = np.zeros(n)
    np.maximum.at(thick, lab.ravel(), dist.ravel())
    # A wall is drawn in the plan's dark ink along its length; in a blurred photo pale
    # furniture outlines and lettering swell to a wall's width, but they are paler or are
    # lettering.
    dark = (gray < (paper + float(np.percentile(gray, 0.5))) / 2) & (wall > 0)
    dark_count = np.bincount(lab[dark], minlength=n)
    lettering = np.zeros(gray.shape, bool)
    for t in texts:
        lettering[max(0, int(t.y0)):int(t.y1) + 1, max(0, int(t.x0)):int(t.x1) + 1] = True
    in_text = np.bincount(lab[lettering & (wall > 0)], minlength=n)
    keep = np.zeros(n, bool)
    for i in range(1, n):
        x, y, w, h, a = stats[i]
        # Short piers between openings are walls too; specks of text are not.
        keep[i] = a >= 2 * k * k and max(w, h) >= 2.5 * k and 2 * thick[i] >= 1.3 * k and dark_count[i] >= 0.8 * max(w, h) and in_text[i] < 0.5 * a
    wall = keep[lab].astype(np.uint8)
    return gray, chroma, barrier, wall


def building_box(wall):
    """The walls of the building (pieces near enough to each other, since doors and windows
    cut the walls into pieces) and their outer box."""
    if not wall.any():
        raise SystemExit("No walls found on the drawing.")
    r = max(25, max(wall.shape) // 60)
    near = cv2.dilate(wall, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
    n, lab = cv2.connectedComponents(near, connectivity=8)
    counts = np.bincount(lab[wall > 0], minlength=n)
    counts[0] = 0
    group = lab == int(np.argmax(counts))
    ys, xs = np.nonzero(group & (wall > 0))
    x0, y0, x1, y1 = int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())
    m = np.zeros_like(wall)
    m[y0:y1 + 1, x0:x1 + 1] = wall[y0:y1 + 1, x0:x1 + 1]
    return m, (x0, y0, x1, y1)


def run_lengths(a):
    """For each set pixel, the length of the run of set pixels it lies in along a row."""
    a = a.astype(np.int32)
    H, W = a.shape
    left = np.zeros_like(a)
    right = np.zeros_like(a)
    acc = np.zeros(H, np.int32)
    for x in range(W):
        acc = (acc + 1) * a[:, x]
        left[:, x] = acc
    acc[:] = 0
    for x in range(W - 1, -1, -1):
        acc = (acc + 1) * a[:, x]
        right[:, x] = acc
    return np.where(a > 0, left + right - 1, 0)


def wall_runs(wall):
    """Split the walls into those running across the sheet and those running up it: a
    pixel belongs to the direction its wall extends further in. A short nib beside a door
    runs along its wall; a wall's thickness never counts as a run across it."""
    h = run_lengths(wall)
    v = run_lengths(wall.T).T
    hb = ((wall > 0) & (h > v)).astype(np.uint8)
    vb = ((wall > 0) & (v > h)).astype(np.uint8)
    return hb, vb


def along_lines(wall, runs, max_gap_px, min_len_px=0, forbid=None):
    """Bridge gaps of up to max_gap_px between pieces of wall running along the same line.
    Only pieces at least min_len_px long take part: a blob left at a door's hinge would
    otherwise line up with a wall's end across a hall. A bridge crossing forbid (a room's
    name: no doorway is drawn through one) joins pieces that only happen to line up."""
    hb, vb = runs[0].copy(), runs[1].copy()
    if min_len_px:
        for b, axis in ((hb, 2), (vb, 3)):
            n, lab, stats, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
            short = np.zeros(n, bool)
            short[1:] = stats[1:, axis] < min_len_px
            b[short[lab]] = 0
    L = max(15, int(max_gap_px)) | 1
    out = np.zeros_like(wall)
    for b, kernel in ((hb, np.ones((1, L), np.uint8)), (vb, np.ones((L, 1), np.uint8))):
        bridge = (cv2.morphologyEx(b, cv2.MORPH_CLOSE, kernel) & (1 - wall)).astype(np.uint8)
        if forbid is not None:
            n, lab = cv2.connectedComponents(bridge, connectivity=8)
            bad = np.unique(lab[forbid & (bridge > 0)])
            bridge[np.isin(lab, bad[bad > 0])] = 0
        out |= bridge
    return out


def wall_to_wall_lines(faint, wall, min_px):
    """Straight thin lines that run from a wall to a wall: the lines drawn across an opening,
    glazing, a sliding door's frame. (A benchtop's front can qualify too; the space it cuts
    off has no name and is joined back to its room.)"""
    near = cv2.dilate(wall, np.ones((5, 5), np.uint8))
    out = np.zeros_like(wall)
    L = max(5, int(min_px))
    for kernel, horizontal in ((np.ones((1, L), np.uint8), True), (np.ones((L, 1), np.uint8), False)):
        lines = cv2.morphologyEx(faint, cv2.MORPH_OPEN, kernel) & (1 - wall)
        n, lab, stats, _ = cv2.connectedComponentsWithStats(lines, connectivity=8)
        for i in range(1, n):
            x, y, w, h, a = stats[i]
            if horizontal:
                ends = near[y:y + h, max(0, x - 2)].any(), near[y:y + h, min(near.shape[1] - 1, x + w + 1)].any()
            else:
                ends = near[max(0, y - 2), x:x + w].any(), near[min(near.shape[0] - 1, y + h + 1), x:x + w].any()
            if all(ends):
                out[lab == i] = 1
    return out


# ---------------------------------------------------------------------------- scale
def find_scale(sheet, box):
    """mm per px in x and y, with how it was found."""
    bx0, by0, bx1, by1 = box
    bw, bh = bx1 - bx0 + 1, by1 - by0 + 1
    # Overall dimensions run between the outer faces, the middles of the outermost lines;
    # the inked box reaches past them by half a pen and a little blur.
    in_x, in_y, blur = face_insets(sheet.img, box)
    fw, fh = bx1 - bx0 - in_x, by1 - by0 - in_y
    cx, cy = (bx0 + bx1) / 2, (by0 + by1) / 2
    # Overall dimensions: the largest number centred on the building, outside it.
    horiz = [t for t in sheet.texts if NUMBER_RE.match(t.s) and not t.vertical and abs(t.cx - cx) < 0.15 * bw and (t.cy < by0 or t.cy > by1)]
    vert = [t for t in sheet.texts if NUMBER_RE.match(t.s) and t.vertical and abs(t.cy - cy) < 0.15 * bh and (t.cx < bx0 or t.cx > bx1)]
    dim_x = max((int(t.s) for t in horiz), default=None)
    dim_y = max((int(t.s) for t in vert), default=None)
    note = {}
    if sheet.paper_mm_per_px:
        for t in sheet.texts:
            m = SCALE_RE.search(t.s)
            if m and 10 <= int(m.group(1)) <= 1000:
                s = sheet.paper_mm_per_px * int(m.group(1))
                note = {"method": "scale note " + m.group(0).replace(" ", ""), "mm_per_px": [s, s]}
                break
    if not note:
        sx = dim_x / fw if dim_x else None
        sy = dim_y / fh if dim_y else None
        if sx is None and sy is None:
            return None, {"method": "none"}
        sx = sx or sy
        sy = sy if sy and abs(sy / sx - 1) < 0.06 else sx
        note = {"method": "overall dimension " + str(dim_x or dim_y), "mm_per_px": [sx, sy]}
    sx, sy = note["mm_per_px"]
    note["blur_px"] = blur
    if dim_x:
        note["check_width"] = {"written": dim_x, "measured": round(fw * sx)}
    if dim_y:
        note["check_depth"] = {"written": dim_y, "measured": round(fh * sy)}
    return (sx, sy), note


def face_insets(img, box):
    """How far in from the inked box the middles of the outside walls' outer lines lie,
    summed over the two sides, across the sheet and up it; and how many px blur spreads a
    line on each side (an edge's 10-90% rise beyond the 1.5 px a crisp render shows)."""
    bx0, by0, bx1, by1 = box
    gray = img.astype(np.int16).mean(axis=2)
    H, W = gray.shape
    paper = float(np.percentile(gray, 85))
    ink = float(np.percentile(gray[by0:by1 + 1, bx0:bx1 + 1], 1))
    thr = (paper + ink) / 2

    def middle(line):
        dark = line < thr
        if not dark[:4].any():
            return None
        s = int(np.argmax(dark))
        e = s
        while e < len(dark) and dark[e]:
            e += 1
        return (s + e - 1) / 2 if e - s < 20 else None

    def cross(line, level):
        idx = np.nonzero(line < level)[0]
        if not len(idx):
            return None
        i = int(idx[0])
        if i == 0:
            return 0.0
        a, b = float(line[i - 1]), float(line[i])
        return i - 1 + (a - level) / (a - b)

    found = {k: [] for k in ("l", "r", "t", "b")}
    rises = []
    for f in np.linspace(0.1, 0.9, 33):
        y = int(by0 + f * (by1 - by0))
        x = int(bx0 + f * (bx1 - bx0))
        for side, line in (("l", gray[y, bx0:bx1 + 1]), ("r", gray[y, bx0:bx1 + 1][::-1]), ("t", gray[by0:by1 + 1, x]), ("b", gray[by0:by1 + 1, x][::-1])):
            m = middle(line[:40])
            if m is not None:
                found[side].append(m)
        for edge in (gray[y, max(0, bx0 - 10):bx0 + 30], gray[y, bx1 - 29:min(W, bx1 + 11)][::-1], gray[max(0, by0 - 10):by0 + 30, x], gray[by1 - 29:min(H, by1 + 11), x][::-1]):
            a, b = cross(edge, paper - 0.1 * (paper - ink)), cross(edge, paper - 0.9 * (paper - ink))
            if a is not None and b is not None and 0 <= b - a < 15:
                rises.append(b - a)
    inset = {k: float(np.median(v)) if v else 0.0 for k, v in found.items()}
    blur = max(0.0, float(np.median(rises)) - 1.5) if rises else 0.0
    return inset["l"] + inset["r"], inset["t"] + inset["b"], round(blur, 2)


# ---------------------------------------------------------------------------- rooms
@dataclass
class Room:
    mask: np.ndarray
    names: list
    areas: list
    rect: tuple = None  # interior, px, inclusive (x0, y0, x1, y1)
    fill: float = 1.0
    id: str = ""
    label: str = ""
    uses: list = None
    pos: dict = None  # side -> px coordinate of the wall centreline (or the cut, when open)
    kind: dict = None  # side -> "exterior" | "partition" | "open"
    edges_mm: dict = None  # left, top, right, bottom on wall centrelines


def interior_rect(mask):
    filled = mask.copy()
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(filled, cnts, -1, 1, thickness=-1)
    cols = filled.sum(0)
    rows = filled.sum(1)

    def extent(v):
        nz = v[v > 0]
        lim = 0.5 * np.percentile(nz, 90)
        idx = np.nonzero(v >= lim)[0]
        return int(idx.min()), int(idx.max())

    x0, x1 = extent(cols)
    y0, y1 = extent(rows)
    fill = float(filled[y0:y1 + 1, x0:x1 + 1].mean())
    return (x0, y0, x1, y1), fill, filled


def label_texts(sheet, box):
    bx0, by0, bx1, by1 = box
    names, areas = [], []
    for t in sheet.texts:
        if not (bx0 < t.cx < bx1 and by0 < t.cy < by1):
            continue
        m = AREA_RE.match(t.s)
        if m:
            areas.append((t, float(m.group(1).replace(",", "."))))
        elif re.search(r"[A-Za-z\u4e00-\u9fff]", t.s) and not NUMBER_RE.match(t.s) and not OUTDOOR.search(t.s):
            names.append(t)
    return names, areas


def best_cut(m, labs, thin):
    """A straight line across an open space that puts names on both sides, preferring a line
    drawn across the opening and one in line with a corner of the space. With no line drawn
    (most scans), a cut in line with a corner is taken when it leaves the pieces closest to
    rectangles."""
    ys, xs = np.nonzero(m)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    poly = cv2.approxPolyDP(max(cnts, key=cv2.contourArea), 3, True).reshape(-1, 2)
    corners_y, corners_x = set(int(p[1]) for p in poly), set(int(p[0]) for p in poly)

    def squareness(axis, c):
        """How close the named pieces left by the cut are to rectangles (the worst of them)."""
        worst = 1.0
        for half in (0, 1):
            part = m.copy()
            if axis == "h":
                part[c:] = 0 if half == 0 else part[c:]
                part[:c] = part[:c] if half == 0 else 0
            else:
                part[:, c:] = 0 if half == 0 else part[:, c:]
                part[:, :c] = part[:, :c] if half == 0 else 0
            n, lab, stats, _ = cv2.connectedComponentsWithStats(part, connectivity=4)
            for i in range(1, n):
                if any(lab[int(t.cy), int(t.cx)] == i for t in labs):
                    x, y, w, h, a = stats[i]
                    worst = min(worst, a / float(w * h))
        return worst

    best = None
    for axis in ("h", "v"):
        corners = corners_y if axis == "h" else corners_x
        lo, hi = (y0, y1) if axis == "h" else (x0, x1)
        for c in range(lo + 3, hi - 2):
            line = m[c] if axis == "h" else m[:, c]
            span = np.nonzero(line)[0]
            if len(span) < 10:
                continue
            seg = slice(span.min(), span.max() + 1)
            near = thin[c - 1:c + 2, seg] if axis == "h" else thin[seg, c - 1:c + 2].T
            cover = float(near.max(0).mean())
            off = min((abs(c - k) for k in corners), default=99)
            lined = cover >= 0.6
            if not lined and off > 1:
                continue
            pos = [(t.cy if axis == "h" else t.cx) for t in labs]
            box = [((t.y0, t.y1) if axis == "h" else (t.x0, t.x1)) for t in labs]
            if not any(p < c for p in pos) or not any(p > c for p in pos):
                continue
            if any(a < c < b for a, b in box):
                continue
            score = min(cover, 1.0) + (0.5 if off <= 4 else 0)
            if not lined:
                score = 0.5 + 0.4 * squareness(axis, c)
            if best is None or score > best[0]:
                best = (score, axis, c)
    return best


def split_space(m, labs, thin, min_px, report):
    out, todo = [], [(m, labs)]
    while todo:
        m, labs = todo.pop()
        if len(labs) <= 1:
            out.append((m, labs))
            continue
        cut = best_cut(m, labs, thin)
        if cut is None or cut[0] < 0.6:
            report["warnings"].append("Could not tell apart %s in one open space; kept as one room." % ", ".join(t.s for t in labs))
            out.append((m, labs))
            continue
        _, axis, c = cut
        for half in (0, 1):
            part = m.copy()
            if axis == "h":
                part[c:] = 0 if half == 0 else part[c:]
                part[:c] = part[:c] if half == 0 else 0
            else:
                part[:, c:] = 0 if half == 0 else part[:, c:]
                part[:, :c] = part[:, :c] if half == 0 else 0
            n, lab = cv2.connectedComponents(part, connectivity=4)
            for i in range(1, n):
                pm = (lab == i).astype(np.uint8)
                pl = [t for t in labs if pm[int(t.cy), int(t.cx)]]
                if pl or pm.sum() >= min_px:
                    todo.append((pm, pl))
    return out


def find_rooms(sheet, barrier, wall, box, scale, report, faint):
    """Rooms: the spaces walls enclose, with door-sized gaps bridged and glazing and opening
    lines on the wall lines counted; an open space holding several names is cut apart."""
    sx, sy = scale
    runs = wall_runs(wall)
    names, areas = label_texts(sheet, box)
    lettering = np.zeros(wall.shape, bool)
    for t in names + [t for t, _ in areas]:
        lettering[max(0, int(t.y0)):int(t.y1) + 1, max(0, int(t.x0)):int(t.x1) + 1] = True
    closure = along_lines(wall, runs, 1300 / sx, 250 / sx, lettering)
    seal = wall_to_wall_lines(faint, wall, 300 / sx)
    solid = (wall | closure | seal).astype(np.uint8)
    free = (1 - cv2.dilate(solid, np.ones((3, 3), np.uint8))).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    bx0, by0, bx1, by1 = box
    min_px = 0.25e6 / (sx * sy)

    def comp_of(t):
        x0, y0, x1, y1 = max(0, int(t.x0) - 4), max(0, int(t.y0) - 4), int(t.x1) + 4, int(t.y1) + 4
        ids, counts = np.unique(lab[y0:y1, x0:x1], return_counts=True)
        best = [(c, i) for i, c in zip(ids, counts) if i and stats[i][4] >= min_px]
        return max(best)[1] if best else 0

    by_comp = {}
    for t in names:
        c = comp_of(t)
        if c:
            by_comp.setdefault(c, []).append(t)
    thin = (faint & (1 - cv2.dilate(wall, np.ones((3, 3), np.uint8)))).astype(np.uint8)
    # No room is narrower than about 300 mm: slivers a cut leaves (over the end of a wall
    # that stops short of it) are trimmed off.
    trim = np.ones((max(3, int(300 / sy)), max(3, int(300 / sx))), np.uint8)

    def trimmed(pm):
        t = cv2.morphologyEx(pm, cv2.MORPH_OPEN, trim)
        return t if t.any() else pm

    rooms = []
    for i in range(1, n):
        x, y, w, h, a = stats[i]
        if a < min_px or x <= bx0 or y <= by0 or x + w - 1 >= bx1 or y + h - 1 >= by1:
            continue
        m = (lab == i).astype(np.uint8)
        labs = by_comp.get(i, [])
        if not labs:
            if a * sx * sy / 1e6 >= 0.8:
                rooms.append(Room(m, [], []))
                report["warnings"].append("A space of %.1f m² has no name written in it; kept as a store." % (a * sx * sy / 1e6))
            continue
        for pm, pl in split_space(m, labs, thin, min_px, report):
            rooms.append(Room(trimmed(pm), sorted(pl, key=lambda t: (t.cy, t.cx)), []))
    for t, v in areas:
        for r in rooms:
            if r.mask[min(int(t.cy), r.mask.shape[0] - 1), min(int(t.cx), r.mask.shape[1] - 1)]:
                r.areas.append(v)
                break
    for r in rooms:
        r.rect, r.fill, _ = interior_rect(r.mask)
        texts = [t.s for t in r.names]
        r.label = " / ".join(texts) if texts else "Store"
        r.uses = uses_for(r.label) if texts else ["storage"]
        if len(texts) > 1:
            report["warnings"].append("One space holds several names (%s); kept as one room." % ", ".join(texts))
        if r.fill < 0.85:
            report["warnings"].append("%s is not a rectangle (%.0f%% of its box is floor); drawn as its bounding rectangle." % (r.label, r.fill * 100))
    region = np.zeros(lab.shape, np.int32)
    for k, r in enumerate(rooms, 1):
        region[r.mask > 0] = k
    return rooms, region, closure, seal


SIDES = {"left": (-1, 0), "right": (1, 0), "top": (0, -1), "bottom": (0, 1)}


def runs(flags):
    out, i, n = [], 0, len(flags)
    while i < n:
        if flags[i]:
            j = i
            while j < n and flags[j]:
                j += 1
            out.append((i, j))
            i = j
        else:
            i += 1
    return out


def measure_sides(rooms, wall, seal, gray, region, scale):
    """For each room side, the wall centreline (from the middle of its two drawn faces) and
    whether the wall is exterior or shared. A side with no wall is open: its line is the
    middle of the opening's drawn lines, or the cut that separated the room."""
    sx, sy = scale
    H, W = wall.shape
    limit = int(800 / min(sx, sy))
    thick = {"exterior": [], "partition": []}
    pens = []
    for k, r in enumerate(rooms, 1):
        x0, y0, x1, y1 = r.rect
        r.pos, r.kind = {}, {}
        for side, (dx, dy) in SIDES.items():
            got, kinds, opened = [], [], []
            for f in np.linspace(0.12, 0.88, 17):
                if dx:
                    x, y = (x0 - 1 if dx < 0 else x1 + 1), int(round(y0 + f * (y1 - y0)))
                else:
                    x, y = int(round(x0 + f * (x1 - x0))), (y0 - 1 if dy < 0 else y1 + 1)
                pts = [(x + dx * i, y + dy * i) for i in range(limit)]
                pts = [(px, py) for px, py in pts if 0 <= px < W and 0 <= py < H]
                w_line = np.array([wall[py, px] for px, py in pts], bool)
                if len(w_line) < 4:
                    continue
                if not w_line[:7].any():
                    s_line = np.array([seal[py, px] for px, py in pts[: int(450 / (sx if dx else sy))]], bool)
                    strokes = runs(s_line)
                    if strokes and strokes[0][0] < 7:
                        c1 = (strokes[0][0] + strokes[0][1] - 1) / 2
                        c2 = (strokes[-1][0] + strokes[-1][1] - 1) / 2
                        centre = (c1 + c2) / 2
                        opened.append(x + dx * centre if dx else y + dy * centre)
                    continue
                s = int(np.argmax(w_line))
                e = s
                while e < len(w_line) and w_line[e]:
                    e += 1
                if e - s < 2:
                    continue
                dark = np.array([gray[py, px] < 120 for px, py in pts[s:e]], bool)
                strokes = runs(dark)
                if len(strokes) >= 2:
                    c1 = s + (strokes[0][0] + strokes[0][1] - 1) / 2
                    c2 = s + (strokes[-1][0] + strokes[-1][1] - 1) / 2
                    centre, t = (c1 + c2) / 2, c2 - c1
                    pens += [(b - a) * (sx if dx else sy) for a, b in (strokes[0], strokes[-1])]
                else:
                    centre, t = (s + e - 1) / 2, e - s
                ex, ey = x + dx * (e + 4), y + dy * (e + 4)
                other = region[ey, ex] if 0 <= ex < W and 0 <= ey < H else 0
                kind = "partition" if other and other != k else "exterior"
                got.append(x + dx * centre if dx else y + dy * centre)
                kinds.append(kind)
                thick[kind].append(t * (sx if dx else sy))
            if len(got) >= 3:
                r.pos[side] = float(np.median(got))
                r.kind[side] = max(set(kinds), key=kinds.count)
            elif len(opened) >= 3:
                r.pos[side] = float(np.median(opened))
                r.kind[side] = "open"
            else:
                # No wall: the room ends at the cut (or the opening's line).
                r.pos[side] = {"left": x0 - 0.5, "right": x1 + 0.5, "top": y0 - 0.5, "bottom": y1 + 0.5}[side]
                r.kind[side] = "open"
    t_ext = float(np.median(thick["exterior"])) if thick["exterior"] else 200.0
    t_part = float(np.median(thick["partition"])) if thick["partition"] else 100.0
    pen = float(np.median(pens)) if pens else 0.0
    return t_ext, t_part, pen


def snap_groups(values, tol, grid, firm=None):
    """Cluster coordinates within tol of each other and snap each cluster to the grid. A
    cluster of firm values (measured wall centrelines) takes their mean; the others (open
    sides, placed by a cut beside a wall's face) join the nearest firm line within twice
    the tolerance, and otherwise cluster among themselves."""
    firm = firm or [True] * len(values)
    out = [0.0] * len(values)

    def cluster(idx):
        groups = []
        for i in sorted(idx, key=lambda i: values[i]):
            if groups and values[i] - values[groups[-1][-1]] <= tol:
                groups[-1].append(i)
            else:
                groups.append([i])
        means = []
        for g in groups:
            m = sum(values[i] for i in g) / len(g)
            means.append(m)
            for i in g:
                out[i] = m
        return means

    lines = cluster([i for i in range(len(values)) if firm[i]])
    loose = []
    for i in range(len(values)):
        if firm[i]:
            continue
        near = min(lines, key=lambda m: abs(m - values[i]), default=None)
        if near is not None and abs(near - values[i]) <= 2 * tol:
            out[i] = near
        else:
            loose.append(i)
    cluster(loose)
    base = min(out)
    return [round((v - base) / grid) * grid for v in out], base


def place_rooms(rooms, scale, grid):
    sx, sy = scale
    xs, ys, fx, fy = [], [], [], []
    for r in rooms:
        xs += [r.pos["left"] * sx, r.pos["right"] * sx]
        ys += [r.pos["top"] * sy, r.pos["bottom"] * sy]
        fx += [r.kind["left"] != "open", r.kind["right"] != "open"]
        fy += [r.kind["top"] != "open", r.kind["bottom"] != "open"]
    sxs, ox = snap_groups(xs, 90, grid, fx)
    sys_, oy = snap_groups(ys, 90, grid, fy)
    for i, r in enumerate(rooms):
        r.edges_mm = {"left": sxs[2 * i], "right": sxs[2 * i + 1], "top": sys_[2 * i], "bottom": sys_[2 * i + 1]}
    return ox, oy


def name_rooms(rooms):
    seen = {}
    base_of = {"bedroom": "bed", "living": "living", "kitchen": "kitchen", "bath": "bath", "hall": "hall", "entry": "entry", "dining": "dining", "utility": "laundry", "garage": "garage", "office": "office", "storage": "store"}
    for r in sorted(rooms, key=lambda r: (r.edges_mm["top"], r.edges_mm["left"])):
        base = base_of.get(r.uses[0], "room")
        n = seen.get(base, 0) + 1
        seen[base] = n
        r.id = base + str(n) if base == "bed" or n > 1 else base


# ---------------------------------------------------------------------------- openings
@dataclass
class Gap:
    a: float  # mm along the line, in plan coordinates
    b: float


def gaps_on_line(wall, horizontal, fixed_mm, lo_mm, hi_mm, scale, origin, thick_mm, min_mm=350):
    """Runs along a wall centreline where the wall is missing."""
    sx, sy = scale
    ox, oy = origin
    if horizontal:
        yc = (fixed_mm + oy) / sy
        h = max(1, int(thick_mm / sy / 4))
        p0, p1 = int(round((lo_mm + ox) / sx)), int(round((hi_mm + ox) / sx))
        band = wall[max(0, int(round(yc)) - h):int(round(yc)) + h + 1, p0:p1 + 1]
        present = band.mean(0) > 0.5
        unit, base = sx, p0 * sx - ox
    else:
        xc = (fixed_mm + ox) / sx
        h = max(1, int(thick_mm / sx / 4))
        p0, p1 = int(round((lo_mm + oy) / sy)), int(round((hi_mm + oy) / sy))
        band = wall[p0:p1 + 1, max(0, int(round(xc)) - h):int(round(xc)) + h + 1]
        present = band.mean(1) > 0.5
        unit, base = sy, p0 * sy - oy
    return [Gap(base + i * unit, base + j * unit) for i, j in runs(~present) if (j - i) * unit >= min_mm]


def door_test(ink, fine, horizontal, fixed_mm, gap, scale, origin, thick_mm, pen=0.0):
    """Look for a leaf and a quarter-circle swing at the gap. The jambs' drawn faces stand a
    pen's width into the gap (and the leaf and the swing's end take a little more on their
    sides), so once a door is found its hinge is placed by the leaf and its width is the
    radius of the swing, both fitted against the ink.
    Returns (score, side, hinge, width, hinge position along the line)."""
    sx, sy = scale
    ox, oy = origin
    H, W_ = ink.shape

    def hit(img, along, across, side):
        if horizontal:
            x, y = (along + ox) / sx, (fixed_mm + side * across + oy) / sy
        else:
            x, y = (fixed_mm + side * across + ox) / sx, (along + oy) / sy
        xi, yi = int(round(x)), int(round(y))
        return 0 <= xi < W_ and 0 <= yi < H and img[yi, xi] > 0

    def swing(img, h_al, W, side, hinge):
        dirn = 1 if hinge == "start" else -1
        leaf = [hit(img, h_al, thick_mm / 2 + f * (W - thick_mm / 2), side) for f in np.linspace(0.15, 0.95, 20)]
        arc = [hit(img, h_al + dirn * W * math.sin(t), W * math.cos(t), side) for t in np.linspace(0.12, 1.4, 26) if W * math.cos(t) > thick_mm / 2]
        if not arc:
            return 0.0, 0.0, 0.0
        sl, sa = float(np.mean(leaf)), float(np.mean(arc))
        # The floor a door sweeps is left clear; paving or deck boards fill it with lines.
        inner = [hit(img, h_al + dirn * r * W * math.sin(t), r * W * math.cos(t), side) for r in (0.4, 0.6, 0.8) for t in np.linspace(0.3, 1.25, 7) if r * W * math.cos(t) > thick_mm]
        clear = 1.0 if not inner or float(np.mean(inner)) < 0.3 else 0.3
        return (0.5 * min(sl, sa) + 0.25 * (sl + sa)) * clear, sl, sa

    def score(img, extra, side, hinge):
        a, b = gap.a - extra / 2, gap.b + extra / 2
        return swing(img, a if hinge == "start" else b, b - a, side, hinge)[0]

    best = (0.0, None, None, gap.b - gap.a, None)
    for side in (-1, 1):
        for hinge in ("start", "end"):
            s = max(score(ink, extra, side, hinge) for extra in (0, 50, 100))
            if s > best[0] + 1e-6:
                best = (s, side, hinge, gap.b - gap.a, None)
    if best[1] is None:
        return best
    _, side, hinge, _, _ = best
    end = gap.a if hinge == "start" else gap.b
    dirn = 1 if hinge == "start" else -1
    # The hinge: where the leaf stands, within a jamb's reach of the gap's end.
    leafs = [(swing(fine, end + dirn * d, gap.b - gap.a, side, hinge)[1], end + dirn * d) for d in np.arange(-100, 101, 6.25)]
    top = max(f for f, _ in leafs)
    # The leaf's line stands against the jamb, its middle half a pen inside the hinge.
    h_al = float(np.mean([p for f, p in leafs if f >= top - 0.04])) - dirn * pen / 2
    # The width: the radius the swing follows from that hinge.
    fits = [(swing(fine, h_al, gap.b - gap.a + extra, side, hinge)[2], extra) for extra in np.arange(-25, 151, 12.5)]
    top = max(f for f, _ in fits)
    extra = float(np.mean([e for f, e in fits if f >= top - 0.04]))
    return best[0], side, hinge, gap.b - gap.a + extra, h_al


def slider_test(barrier, horizontal, fixed_mm, gap, scale, origin, thick_mm):
    """Sliding panels: lines in the wall that run unbroken from one side of the gap part of
    the way across it (glazing a photo has washed out shows only in broken pieces)."""
    sx, sy = scale
    ox, oy = origin
    if horizontal:
        yc = (fixed_mm + oy) / sy
        h = int(thick_mm / sy) + 2
        a, b = int((gap.a + ox) / sx) + 2, int((gap.b + ox) / sx) - 2
        band = barrier[int(yc) - h:int(yc) + h + 1, a:b]
    else:
        xc = (fixed_mm + ox) / sx
        h = int(thick_mm / sx) + 2
        a, b = int((gap.a + oy) / sy) + 2, int((gap.b + oy) / sy) - 2
        band = barrier[a:b, int(xc) - h:int(xc) + h + 1]
        band = band.T
    panels = 0
    for row in band:
        n = len(row)
        if n < 10:
            continue
        pieces = runs(row > 0)
        if not pieces:
            continue
        s, e = max(pieces, key=lambda p: p[1] - p[0])
        from_start, to_end = s <= 3, e >= n - 3
        if 0.3 * n <= e - s <= 0.8 * n and from_start != to_end:
            panels += 1
    return panels >= 2


def shared_spans(rooms):
    out = []
    for i, a in enumerate(rooms):
        for b in rooms[i + 1:]:
            ea, eb = a.edges_mm, b.edges_mm
            for s1, s2 in (("bottom", "top"), ("top", "bottom")):
                if ea[s1] == eb[s2]:
                    lo, hi = max(ea["left"], eb["left"]), min(ea["right"], eb["right"])
                    if hi - lo > 1:
                        out.append((a, b, True, ea[s1], lo, hi, s1))
            for s1, s2 in (("right", "left"), ("left", "right")):
                if ea[s1] == eb[s2]:
                    lo, hi = max(ea["top"], eb["top"]), min(ea["bottom"], eb["bottom"])
                    if hi - lo > 1:
                        out.append((a, b, False, ea[s1], lo, hi, s1))
    return out


def subtract(lo, hi, cuts):
    spans = [(lo, hi)]
    for a, b in cuts:
        nxt = []
        for s, e in spans:
            if b <= s or a >= e:
                nxt.append((s, e))
            else:
                if a > s:
                    nxt.append((s, a))
                if b < e:
                    nxt.append((b, e))
        spans = nxt
    return [(s, e) for s, e in spans if e - s > 1]


def fmt(v):
    return str(int(round(v)))


OPP = {"top": "bottom", "bottom": "top", "left": "right", "right": "left"}


def find_openings(rooms, wall, barrier, strong, scale, origin, t_ext, t_part, pen, grid):
    # Leaves and swings are drawn in the plan's ink, darker than a deck's or paving's fill.
    ink = cv2.dilate(strong, np.ones((5, 5), np.uint8))
    fine = cv2.dilate(strong, np.ones((3, 3), np.uint8))
    snap = lambda v: round(v / grid) * grid
    centred = lambda mid, lo, hi: abs(mid - (lo + hi) / 2) <= 0.8 * grid
    lines = {"open": [], "doors": [], "openings": [], "windows": []}
    hints = []  # per door line, in order: where its hinge was seen (plan mm), or None
    entrances = []
    taken = {}

    def hinge_at(horiz, fixed, h_al):
        return [h_al, fixed] if horiz else [fixed, h_al]

    def door_mid(h_al, W, hinge):
        return h_al + (W / 2 if hinge == "start" else -W / 2)

    for a, b, horiz, fixed, lo, hi, side_a in shared_spans(rooms):
        taken.setdefault((a.id, side_a), []).append((lo, hi))
        taken.setdefault((b.id, OPP[side_a]), []).append((lo, hi))
        gaps = gaps_on_line(wall, horiz, fixed, lo, hi, scale, origin, t_part)
        # Which room is on the + side of the line (larger x or y).
        plus = b if side_a in ("bottom", "right") else a
        minus = a if plus is b else b
        if sum(g.b - g.a for g in gaps) >= 0.85 * (hi - lo):
            lines["open"].append("    open between %s and %s" % (minus.id, plus.id))
            continue
        for g in gaps:
            c = snap((g.a + g.b) / 2 - lo)
            score, side, hinge, W, h_al = door_test(ink, fine, horiz, fixed, g, scale, origin, t_part, pen)
            if score >= 0.55:
                into = plus if side == 1 else minus
                c = snap(door_mid(h_al, W, hinge) - lo)
                lines["doors"].append("  door between %s and %s at %s from start width %s swing into %s hinge near %s" % (minus.id, plus.id, fmt(c), fmt(snap(W)), into.id, hinge))
                hints.append(hinge_at(horiz, fixed, h_al))
            elif slider_test(barrier, horiz, fixed, g, scale, origin, t_part):
                lines["doors"].append("  door sliding between %s and %s at %s from start width %s" % (minus.id, plus.id, fmt(c), fmt(snap(g.b - g.a + pen))))
                hints.append(None)
            else:
                lines["openings"].append("  opening between %s and %s at %s from start width %s" % (minus.id, plus.id, fmt(c), fmt(snap(g.b - g.a + pen))))
    for r in rooms:
        e = r.edges_mm
        for side, (horiz, fixed, lo, hi) in {
            "top": (True, e["top"], e["left"], e["right"]),
            "bottom": (True, e["bottom"], e["left"], e["right"]),
            "left": (False, e["left"], e["top"], e["bottom"]),
            "right": (False, e["right"], e["top"], e["bottom"]),
        }.items():
            for s, t in subtract(lo, hi, taken.get((r.id, side), [])):
                for g in gaps_on_line(wall, horiz, fixed, s, t, scale, origin, t_ext):
                    mid = (g.a + g.b) / 2
                    score, sgn, hinge, W, h_al = door_test(ink, fine, horiz, fixed, g, scale, origin, t_ext, pen)
                    if score >= 0.55:
                        mid = door_mid(h_al, W, hinge)
                    at = "" if centred(mid, lo, hi) else " at %s from start" % fmt(snap(mid - lo))
                    inward = sgn == (1 if side in ("top", "left") else -1)
                    if score >= 0.55:
                        swing = "swing into %s" % r.id if inward else "swing out"
                        # A door must say where it sits, even when that is the middle.
                        lines["doors"].append("  door on %s.%s%s width %s %s hinge near %s" % (r.id, side, at or " at center", fmt(snap(W)), swing, hinge))
                        hints.append(hinge_at(horiz, fixed, h_al))
                        entrances.append((side, W))
                    elif slider_test(barrier, horiz, fixed, g, scale, origin, t_ext):
                        lines["doors"].append("  door sliding on %s.%s%s width %s" % (r.id, side, at or " at center", fmt(snap(g.b - g.a + pen))))
                        hints.append(None)
                    else:
                        # Glazing is drawn to the wall's faces, so a window's gap is its width.
                        lines["windows"].append("  window on %s.%s%s width %s" % (r.id, side, at, fmt(snap(g.b - g.a))))
    return lines, entrances, hints


# ---------------------------------------------------------------------------- fixtures
@dataclass
class Blob:
    x0: int
    y0: int
    x1: int
    y1: int

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2


FRONT_DEEP = {"fridge"}  # in a corner these stand with their depth along the wall's normal
KEEP_SIZE = {"kitchen_sink", "bathtub", "shower", "counter", "fridge"}


def find_fixtures(rooms, sheet, barrier, gray, scale, origin, report, t_ext, t_part):
    """Sinks, cooktops, fridges, baths, showers, basins, WCs and washing machines, read from
    the shapes drawn inside them (burner rings, bowls, a tub), and set against the wall each
    stands at. The services layout puts the water and power points where these are."""
    sx, sy = scale
    ox, oy = origin
    H, W = gray.shape
    free = (1 - cv2.dilate(barrier, np.ones((3, 3), np.uint8))).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    inside_rooms = np.zeros(gray.shape, bool)
    for r in rooms:
        inside_rooms |= r.mask > 0
    bg = float(np.median(gray[inside_rooms & (free > 0)]))
    text_mask = np.zeros(gray.shape, bool)
    for t in sheet.texts:
        text_mask[max(0, int(t.y0) - 3):int(t.y1) + 4, max(0, int(t.x0) - 3):int(t.x1) + 4] = True
    # Small closed rings in the raw linework: burners, drums, drains.
    cnts, _ = cv2.findContours(barrier, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
    rings = []
    for c in cnts:
        a = cv2.contourArea(c)
        p = cv2.arcLength(c, True)
        if a < 6 or p == 0:
            continue
        (cx, cy), rad = cv2.minEnclosingCircle(c)
        if 4 * math.pi * a / (p * p) > 0.7 and 35 <= rad * sx <= 160 and not text_mask[int(cy), int(cx)]:
            rings.append((cx, cy, rad))

    def size(b):
        return (b.x1 - b.x0 + 3) * sx, (b.y1 - b.y0 + 3) * sy

    def grow(b, bounds, limit_mm=450):
        """Out from a drawn bowl or tub to the edge of the piece it is part of: through
        anything drawn (outline, tinted top, white bowl), stopping at the room's own floor."""
        x0, y0, x1, y1 = b.x0, b.y0, b.x1, b.y1
        bx0, by0, bx1, by1 = bounds
        lim = int(limit_mm / min(sx, sy))
        drawn = lambda px: (np.abs(px.astype(np.float32) - bg) > 2).mean() > 0.5
        for _ in range(lim):
            moved = False
            for side in ("l", "r", "t", "b"):
                if side == "l" and x0 > bx0 and drawn(gray[y0:y1 + 1, x0 - 1]):
                    x0 -= 1
                    moved = True
                elif side == "r" and x1 < bx1 and drawn(gray[y0:y1 + 1, x1 + 1]):
                    x1 += 1
                    moved = True
                elif side == "t" and y0 > by0 and drawn(gray[y0 - 1, x0:x1 + 1]):
                    y0 -= 1
                    moved = True
                elif side == "b" and y1 < by1 and drawn(gray[y1 + 1, x0:x1 + 1]):
                    y1 += 1
                    moved = True
            if not moved:
                break
        return Blob(x0, y0, x1, y1)

    def surround_tinted(b):
        """Is the bowl set in a tinted top (a basin) rather than standing on the floor (a WC)?"""
        ring = np.zeros(gray.shape, bool)
        ring[max(0, b.y0 - 12):b.y1 + 13, max(0, b.x0 - 12):b.x1 + 13] = True
        ring[max(0, b.y0 - 5):b.y1 + 6, max(0, b.x0 - 5):b.x1 + 6] = False
        g = gray[ring]
        return len(g) and float(((g > 225) & (g < bg - 3)).mean()) > 0.35

    out, found = [], {}
    for r in rooms:
        wet = [u for u in r.uses if u in ("kitchen", "bath", "wc", "utility")]
        if not wet:
            continue
        x0, y0, x1, y1 = r.rect
        # Grow up to the wall faces, a pixel or two past the clear floor.
        bounds = (x0 - 2, y0 - 2, x1 + 2, y1 + 2)
        blobs = []
        for i in range(1, n):
            x, y, w, h, a = stats[i]
            if x < x0 - 2 or y < y0 - 2 or x + w > x1 + 3 or y + h > y1 + 3:
                continue
            if a * sx * sy < 2000 or (w * h) > 0.4 * (x1 - x0) * (y1 - y0):
                continue
            b = Blob(x, y, x + w - 1, y + h - 1)
            if text_mask[b.y0:b.y1 + 1, b.x0:b.x1 + 1].mean() > 0.3:
                continue
            white = float(gray[lab == i].mean()) > bg + 2
            blobs.append((b, white, a / (w * h)))
        bowls = [b for b, white, fill in blobs if white and fill > 0.6 and 180 <= max(size(b)) <= 950 and 120 <= min(size(b)) <= 650]
        tubs = [b for b, white, fill in blobs if white and fill > 0.8 and 1100 <= max(size(b)) <= 2000 and 380 <= min(size(b)) <= 900]
        trays = [b for b, white, fill in blobs if white and fill > 0.8 and 700 <= min(size(b)) and max(size(b)) <= 1400]
        tints = [b for b, white, fill in blobs if not white and fill > 0.9 and 400 <= min(size(b)) and max(size(b)) <= 1000]
        my_rings = [(cx, cy, rad) for cx, cy, rad in rings if x0 <= cx <= x1 and y0 <= cy <= y1]
        items = []  # (category, outer blob)

        def touching(a, b, gap_mm=150):
            return max(0, max(a.x0, b.x0) - min(a.x1, b.x1)) * sx <= gap_mm and max(0, max(a.y0, b.y0) - min(a.y1, b.y1)) * sy <= gap_mm

        if "kitchen" in wet:
            groups = []
            for c in my_rings:
                for g in groups:
                    if any(abs(c[0] - d[0]) * sx < 650 and abs(c[1] - d[1]) * sy < 650 for d in g):
                        g.append(c)
                        break
                else:
                    groups.append([c])
            run = []
            for g in groups:
                if len(g) < 3:
                    continue
                # The cooktop is placed by its burners; its body joins the bench around it.
                b = Blob(int(min(c[0] - c[2] for c in g)), int(min(c[1] - c[2] for c in g)), int(max(c[0] + c[2] for c in g)), int(max(c[1] + c[2] for c in g)))
                items.append(("stove", b))
                run.append(b)
            sinks = [b for b in bowls if not any(touching(b, s, 0) for s in run)]
            if sinks:
                o = grow(max(sinks, key=lambda b: (b.x1 - b.x0) * (b.y1 - b.y0)), bounds)
                items.append(("kitchen_sink", o))
                run.append(o)
            for b in tints:
                if any(b.x0 <= s.cx <= b.x1 and b.y0 <= s.cy <= b.y1 for s in run):
                    continue
                if any(touching(b, s) for s in run):
                    items.append(("counter", b))
                elif not any(k == "fridge" for k, _ in items):
                    # A fridge's door line cuts its tint in two; take the whole outline.
                    items.append(("fridge", grow(b, bounds)))
        if "bath" in wet or "wc" in wet:
            for b in tubs:
                items.append(("bathtub", grow(b, bounds)))
            for b in trays:
                if not any(touching(b, t, 0) for t in tubs):
                    items.append(("shower", grow(b, bounds)))
            for b in bowls:
                if any(touching(b, t, 0) for t in tubs):
                    continue
                items.append(("basin" if surround_tinted(b) else "wc", grow(b, bounds)))
        if "utility" in wet:
            for b in bowls:
                big = max(size(b)) >= 350 and max(size(b)) / min(size(b)) < 1.25
                items.append(("washer" if big else "laundry_sink", grow(b, bounds)))

        e = r.edges_mm
        for cat, o in items:
            # A piece grown to its outline is measured as drawn; a tinted top read from inside
            # its outline is short by the outline and the ink grown round it.
            pad = 5 if cat == "counter" else 0
            lx, ly = (o.x1 - o.x0 + pad) * sx, (o.y1 - o.y0 + pad) * sy
            # Only a side with a wall can be backed onto.
            dist = {s: v for s, v in {"left": (o.x0 - x0) * sx, "right": (x1 - o.x1) * sx, "top": (o.y0 - y0) * sy, "bottom": (y1 - o.y1) * sy}.items() if r.kind.get(s) != "open"}
            if not dist:
                continue
            near_walls = [s for s in dist if dist[s] <= 150] or [min(dist, key=dist.get)]
            if dist[near_walls[0]] > 900:
                report["warnings"].append("A %s in %s stands away from the walls; left out." % (cat, r.label))
                continue

            def along_first(s):
                along, depth = (lx, ly) if s in ("top", "bottom") else (ly, lx)
                return (depth > along) if cat not in FRONT_DEEP else (along > depth)

            side = sorted(near_walls, key=lambda s: (along_first(s), dist[s]))[0]
            if side in ("top", "bottom"):
                along_pos, along_len, depth = (o.x0 + o.x1 + 1) / 2 * sx - ox - e["left"], lx, ly
            else:
                along_pos, along_len, depth = (o.y0 + o.y1 + 1) / 2 * sy - oy - e["top"], ly, lx
            line = "  furniture %s against %s.%s offset %s" % (cat, r.id, side, fmt(round(along_pos / 50) * 50))
            if cat in KEEP_SIZE:
                if cat == "counter":
                    if depth < 700:
                        depth = 600  # benchtops are 600 deep; the drawn tint stops short of the wall
                elif dist[side] <= 150:
                    # The back of a piece merges with the wall's line, so measure from the wall face.
                    half = (t_ext if r.kind.get(side) == "exterior" else t_part) / 2
                    face = {"left": e["left"] + half, "right": e["right"] - half, "top": e["top"] + half, "bottom": e["bottom"] - half}[side]
                    far = {"left": (o.x1 + 1) * sx - ox, "right": o.x0 * sx - ox, "top": (o.y1 + 1) * sy - oy, "bottom": o.y0 * sy - oy}[side]
                    depth = abs(far - face)
                line += " size %sx%s" % (fmt(round(along_len / 50) * 50), fmt(round(depth / 50) * 50))
            out.append(line)
            found[cat] = found.get(cat, 0) + 1
    report["fixtures"] = found
    return out


# ---------------------------------------------------------------------------- outdoor

def find_outdoor(sheet, img, box, scale, origin, grid, faces=None):
    """Decks, patios and balconies: the tinted area around an outdoor name outside the walls."""
    sx, sy = scale
    ox, oy = origin
    bx0, by0, bx1, by1 = box
    # Matched on a smoothed sheet, so a photo's grain does not break the tint up.
    rgb = cv2.medianBlur(img, 5).astype(np.int16)
    gray = rgb.mean(axis=2)
    paper = np.median(rgb[gray >= np.percentile(gray, 85)], axis=0)
    out = []
    snap = lambda v: round(v / grid) * grid
    for t in sheet.texts:
        if not OUTDOOR.search(t.s) or (bx0 < t.cx < bx1 and by0 < t.cy < by1):
            continue
        x0, y0, x1, y1 = int(t.x0), int(t.y0), int(t.x1), int(t.y1)
        ring = np.concatenate([rgb[max(0, y0 - 12):y0 - 2, x0:x1].reshape(-1, 3), rgb[y1 + 2:y1 + 12, x0:x1].reshape(-1, 3)])
        if not len(ring):
            continue
        vals, counts = np.unique(ring, axis=0, return_counts=True)
        tint = vals[np.argmax(counts)]
        # A name on bare paper (a legend, a note) has no area of its own.
        apart = float(np.abs(tint - paper).max())
        if apart < 6:
            continue
        m = (np.abs(rgb - tint).max(axis=2) <= min(6.0, apart / 2)).astype(np.uint8)
        m[by0:by1 + 1, bx0:bx1 + 1] = 0
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        n, lab, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=4)
        ids, counts = np.unique(lab[max(0, y0 - 12):y1 + 12, x0:x1], return_counts=True)
        ids = [(c, i) for i, c in zip(ids, counts) if i]
        if not ids:
            continue
        i = max(ids)[1]
        if stats[i][4] * sx * sy < 1e6 or stats[i][2] * stats[i][3] > 2 * (bx1 - bx0) * (by1 - by0):
            continue
        # The deck's own body, without the dimension and extension lines that touch it.
        (x, y, x1_, y1_), _, _ = interior_rect((lab == i).astype(np.uint8))
        left, top = snap(x * sx - ox), snap(y * sy - oy)
        right, bottom = snap((x1_ + 1) * sx - ox), snap((y1_ + 1) * sy - oy)
        # A deck built against the house meets its outside face; the blur of a photo and
        # the wall's line take a strip off that edge.
        for f in (faces or {}).values():
            left, top, right, bottom = [f if abs(v - f) <= 200 else v for v in (left, top, right, bottom)]
        kind = "deck"
        for word, k in (("patio", "patio"), ("balcony|阳台", "balcony"), ("lawn|garden|花园", "lawn")):
            if re.search(word, t.s, re.I):
                kind = k
        out.append('  outdoor %s at (%s,%s) size %sx%s label %s' % (kind, fmt(left), fmt(top), fmt(right - left), fmt(bottom - top), json.dumps(t.s, ensure_ascii=False)))
    return out


def title_of(sheet, fallback):
    for t in sheet.texts:
        if t.s.upper() in ("PROJECT", "项目", "工程名称", "项目名称"):
            row = [u for u in sheet.texts if u is not t and abs(u.cy - t.cy) < 8 and u.x0 > t.x1]
            if row:
                return min(row, key=lambda u: u.x0).s
    return fallback


# ---------------------------------------------------------------------------- main
def convert(path, out, grid=50, width_mm=None, debug=None):
    report = {"input": str(path), "warnings": []}
    sheet = load(path)
    report["source"] = sheet.source
    # With the scale known, wear away anything thinner than about 75 mm, so door leaves,
    # sliding panels and (in a blurred photo) deck boards do not pass for walls. The scale
    # comes from the walls' outline, so the two are settled together.
    k, seen = 5, set()
    lettering = [t for t in sheet.texts if not NUMBER_RE.match(t.s.strip())]
    while k not in seen:
        seen.add(k)
        gray, chroma, barrier, wall = masks(sheet.img, k, lettering)
        wall, box = building_box(wall)
        if width_mm:
            s = width_mm / (box[2] - box[0] + 1)
            scale, note = (s, s), {"method": "given width %d mm" % width_mm, "mm_per_px": [s, s]}
        else:
            scale, note = find_scale(sheet, box)
        if not scale:
            raise SystemExit("Could not find the scale: no scale note and no overall dimension. Give the outside width with --width-mm.")
        # Blur spreads every line on both sides; a door leaf must not swell to a wall.
        k = int(np.clip(round(90 / min(scale) + 2 * note.get("blur_px", 0)), 3, 13))
    report["scale"] = note
    paper = float(np.percentile(gray, 85))
    # Faint lines: anything clearly darker than the paper that is a line, not a tinted area.
    light = ((gray < paper - 8) & (chroma < 45)).astype(np.uint8)
    areas = cv2.morphologyEx(light, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    faint = (barrier | (light & (1 - areas))).astype(np.uint8)
    rooms, region, closure, seal = find_rooms(sheet, barrier, wall, box, scale, report, faint)
    if not rooms:
        raise SystemExit("No named rooms found on the drawing.")
    t_ext, t_part, pen = measure_sides(rooms, wall, seal, gray, region, scale)
    t_ext, t_part = int(round(t_ext / 10) * 10), int(round(t_part / 10) * 10)
    origin = place_rooms(rooms, scale, grid)
    name_rooms(rooms)
    bx0, by0, bx1, by1 = box
    darkest = float(np.percentile(gray[by0:by1 + 1, bx0:bx1 + 1], 1))
    strong = (barrier & (gray < paper - 0.2 * (paper - darkest))).astype(np.uint8)
    lines, entrances, hints = find_openings(rooms, wall, barrier, strong, scale, origin, t_ext, t_part, pen, grid)
    faces = {"left": min(r.edges_mm["left"] for r in rooms) - t_ext / 2, "top": min(r.edges_mm["top"] for r in rooms) - t_ext / 2,
             "right": max(r.edges_mm["right"] for r in rooms) + t_ext / 2, "bottom": max(r.edges_mm["bottom"] for r in rooms) + t_ext / 2}
    outdoor = find_outdoor(sheet, sheet.img, box, scale, origin, grid, faces)
    fixtures = find_fixtures(rooms, sheet, barrier, gray, scale, origin, report, t_ext, t_part)

    name = title_of(sheet, Path(path).stem)
    paper = "A3 landscape" if sheet.img.shape[1] >= sheet.img.shape[0] else "A3 portrait"
    m = next((SCALE_RE.search(t.s) for t in sheet.texts if SCALE_RE.search(t.s)), None)
    street = {"top": "north", "bottom": "south", "left": "west", "right": "east"}
    src = ["plan %s {" % json.dumps(name, ensure_ascii=False), "  units mm", "  paper " + paper]
    if m:
        src.append("  scale 1:" + m.group(1))
    src += ["  north up", "  dims auto all", "  schedule rooms"]
    if entrances:
        src.append("  site { street %s }" % street[max(entrances, key=lambda d: d[1])[0]])
    src.append("")
    for r in sorted(rooms, key=lambda r: (r.edges_mm["top"], r.edges_mm["left"])):
        e = r.edges_mm
        src.append("  room id=%s at (%s,%s) size %sx%s label %s uses %s" % (r.id, fmt(e["left"]), fmt(e["top"]), fmt(e["right"] - e["left"]), fmt(e["bottom"] - e["top"]), json.dumps(r.label, ensure_ascii=False), " ".join(r.uses)))
    src.append("")
    src.append("  walls from rooms exterior %d partition %d" % (t_ext, t_part) + (" {" if lines["open"] else ""))
    if lines["open"]:
        src += lines["open"] + ["  }"]
    src.append("")
    src += lines["doors"] + lines["openings"] + [""] + lines["windows"]
    if fixtures:
        src += [""] + fixtures
    if outdoor:
        src += [""] + outdoor
    src += ["", "  title { project %s }" % json.dumps(name, ensure_ascii=False), "}", ""]
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text("\n".join(src), encoding="utf-8")
    report["door_hinges"] = hints

    report["walls"] = {"exterior_mm": t_ext, "partition_mm": t_part, "pen_mm": round(pen)}
    report["rooms"] = []
    for r in rooms:
        e = r.edges_mm
        w, h = e["right"] - e["left"], e["bottom"] - e["top"]
        entry = {"id": r.id, "label": r.label, "uses": r.uses, "at": [e["left"], e["top"]], "size": [w, h], "area_m2": round(w * h / 1e6, 2)}
        if r.areas:
            entry["written_area_m2"] = r.areas[0]
            if abs(r.areas[0] - w * h / 1e6) > max(0.3, 0.04 * r.areas[0]):
                report["warnings"].append("%s measures %.1f m² but %.1f m² is written in it." % (r.label, w * h / 1e6, r.areas[0]))
        report["rooms"].append(entry)
    report["counts"] = {k: len(v) for k, v in lines.items()} | {"outdoor": len(outdoor)}
    if debug:
        write_debug(debug, sheet, barrier, wall, closure, seal, rooms, box)
    return report


def write_debug(folder, sheet, barrier, wall, closure, seal, rooms, box):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    vis = sheet.img.copy()
    rng = np.random.default_rng(3)
    for r in rooms:
        col = rng.integers(70, 210, 3)
        sel = r.mask.astype(bool)
        vis[sel] = (vis[sel] * 0.45 + col * 0.55).astype(np.uint8)
    vis[wall > 0] = (200, 50, 50)
    vis[closure > 0] = (240, 160, 0)
    vis[(seal > 0) & (wall == 0)] = (0, 140, 255)
    for r in rooms:
        x0, y0, x1, y1 = r.rect
        cv2.rectangle(vis, (x0, y0), (x1, y1), (0, 0, 0), 2)
        cv2.putText(vis, r.id, (x0 + 8, y0 + 30), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 2)
    x0, y0, x1, y1 = box
    pad = 120
    crop = vis[max(0, y0 - pad):y1 + pad, max(0, x0 - pad):x1 + pad]
    cv2.imwrite(str(folder / "segmentation.png"), cv2.cvtColor(crop, cv2.COLOR_RGB2BGR))
    cv2.imwrite(str(folder / "sheet.png"), cv2.cvtColor(sheet.img, cv2.COLOR_RGB2BGR))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("drawing")
    ap.add_argument("out")
    ap.add_argument("--grid", type=int, default=50, help="snap dimensions to this many mm (default 50)")
    ap.add_argument("--width-mm", type=float, help="the building's outside width, when the drawing shows no scale")
    ap.add_argument("--report", help="write what was found as JSON")
    ap.add_argument("--debug", help="folder for images of what was found")
    a = ap.parse_args()
    report = convert(a.drawing, a.out, a.grid, a.width_mm, a.debug)
    if a.report:
        Path(a.report).write_text(json.dumps(report, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("source", "scale", "walls", "counts")}, ensure_ascii=False))
    for w in report["warnings"]:
        print("warning:", w)


if __name__ == "__main__":
    main()

