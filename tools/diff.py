#!/usr/bin/env python3
"""Compare two folders of shots pixel by pixel.

Usage: python3 tools/diff.py shots/before shots/after
Prints max / mean absolute difference (0-255) and the share of changed pixels per frame.
Exits 1 if any frame differs.
"""
import os, sys
import numpy as np
from PIL import Image

a, b = sys.argv[1], sys.argv[2]
bad = 0
for name in sorted(os.listdir(a)):
    if not name.endswith('.png'): continue
    pb = os.path.join(b, name)
    if not os.path.exists(pb): print(f'{name}: missing in {b}'); bad += 1; continue
    x = np.asarray(Image.open(os.path.join(a, name)).convert('RGB'), dtype=np.int16)
    y = np.asarray(Image.open(pb).convert('RGB'), dtype=np.int16)
    if x.shape != y.shape: print(f'{name}: size {x.shape} vs {y.shape}'); bad += 1; continue
    d = np.abs(x - y)
    changed = (d.max(axis=2) > 0).mean() * 100
    print(f'{name}: max {d.max()}  mean {d.mean():.4f}  changed {changed:.3f}% of pixels')
    bad += d.max() > 0
sys.exit(1 if bad else 0)
