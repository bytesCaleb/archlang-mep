"""Make a phone-photo-like picture of a drawing, for testing: the sheet lying a little askew
on a desk, lit unevenly, slightly soft and noisy, saved as JPEG.

    python convert/simulate_photo.py <drawing.png> <photo.jpg>
"""
import sys

import cv2
import numpy as np

src, out = sys.argv[1], sys.argv[2]
sheet = cv2.imread(src)
h, w = sheet.shape[:2]
W, H = 4032, 3024
rng = np.random.default_rng(7)
# A wooden desk: warm, uneven.
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
desk = np.zeros((H, W, 3), np.float32)
desk[..., 0] = 70 + 15 * np.sin(xx / 90.0) + 10 * (yy / H)
desk[..., 1] = 95 + 15 * np.sin(xx / 90.0) + 10 * (yy / H)
desk[..., 2] = 135 + 20 * np.sin(xx / 90.0) + 10 * (yy / H)
# The sheet, seen from a little to one side and turned a few degrees.
dst = np.float32([[300, 330], [3760, 230], [3850, 2780], [210, 2850]])
M = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), dst)
paper = cv2.warpPerspective(sheet, M, (W, H), flags=cv2.INTER_CUBIC).astype(np.float32)
mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), M, (W, H)).astype(np.float32)[..., None] / 255
img = desk * (1 - mask) + paper * mask
# Light from the top left, a soft shadow to the right.
light = 0.78 + 0.22 * (1 - xx / W) * (1 - 0.4 * yy / H)
img *= light[..., None]
img = cv2.GaussianBlur(img, (0, 0), 1.1)
img += rng.normal(0, 3.5, img.shape)
cv2.imwrite(out, np.clip(img, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 85])
print(out, W, H)
