#!/usr/bin/env python3
"""Builds optimized offline figure copies under public/offline/figures/{ppl,ir,cpl}/."""
from pathlib import Path
from PIL import Image
import shutil

ROOT = Path(__file__).resolve().parents[2]
SOURCES = {
    'ppl': (ROOT / 'src/assets/figures', 1800),
    'ir': (ROOT / 'public/faa-figures/ir', 1450),
    'cpl': (ROOT / 'public/faa-figures/cpl', 1800),
}
OUT = ROOT / 'public/offline/figures'

total = 0
for mode, (src, max_dim) in SOURCES.items():
    dest_dir = OUT / mode
    dest_dir.mkdir(parents=True, exist_ok=True)
    for f in sorted(src.glob('figure_*.jpg')):
        dest = dest_dir / f.name
        try:
            with Image.open(f) as im:
                im = im.convert('RGB')
                w, h = im.size
                if max(w, h) > max_dim:
                    ratio = max_dim / max(w, h)
                    im = im.resize((max(1, int(w * ratio)), max(1, int(h * ratio))), Image.LANCZOS)
                im.save(dest, 'JPEG', quality=76, optimize=True, progressive=True)
                total += dest.stat().st_size
        except Exception as e:
            print('WARN', f, e)
            shutil.copy2(f, dest)
            total += dest.stat().st_size
    count = len(list(dest_dir.glob('figure_*.jpg')))
    size_mb = sum(x.stat().st_size for x in dest_dir.glob('figure_*.jpg')) / (1024 * 1024)
    print(f'{mode}: {count} figures, {size_mb:.1f} MB')
print(f'TOTAL: {total / (1024 * 1024):.1f} MB')
