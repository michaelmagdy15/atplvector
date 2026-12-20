#!/usr/bin/env python3
"""
Extract FAA Airman Knowledge Testing Supplement Figures for ATPLVector:
  - Part A: Missing PPL/CPL figures (FAA-CT-8080-2H numbering) from Jeppesen PPL PDF
            into `src/assets/figures/figure_<N>.jpg` and update `figure_map.json`.
  - Part B: All official IR Testing Supplement figures (FAA-CT-8080-3F numbering) from
            `IR Test guide figures -by MaxAI.pdf` into `public/faa-figures/ir/figure_<N>.jpg`
            + `public/faa-figures/ir/manifest.json` (separate namespace — zero collision!).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import fitz

fitz.TOOLS.mupdf_display_errors(False)
sys.stdout.reconfigure(encoding="utf-8")

REPO_ROOT = Path(__file__).resolve().parents[2]
PPL_PDF_DEFAULT = Path(r"C:\Users\Mi5a\Desktop\FAA-TEST-GUIDE-QUESTION-BANK\Jeppesen Private Pilot Test Guide.pdf")
CPL_PDF_DEFAULT = Path(r"C:\Users\Mi5a\Desktop\gggg\Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf")
IR_SUPP_PDF_DEFAULT = Path(r"C:\Users\Mi5a\Desktop\gggg\IR Test guide figures -by MaxAI.pdf")

PPL_CPL_OUT = REPO_ROOT / "src" / "assets" / "figures"
IR_OUT = REPO_ROOT / "public" / "faa-figures" / "ir"


def _save_page_jpeg(page: fitz.Page, out_path: Path, dpi: int = 150, quality: int = 80) -> int:
    pix = page.get_pixmap(dpi=dpi, alpha=False)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pix.save(str(out_path), output="jpeg", jpg_quality=quality)
    return out_path.stat().st_size


def extract_missing_ppl_cpl_figures(ppl_pdf: Path, cpl_pdf: Path) -> dict:
    cpl_qs = json.loads((REPO_ROOT / "public" / "question-bank" / "faa" / "cpl_questions.json").read_text(encoding="utf-8"))
    ppl_qs = json.loads((REPO_ROOT / "public" / "question-bank" / "faa" / "ppl_questions.json").read_text(encoding="utf-8"))

    needed: set[int] = set()
    for q in cpl_qs:
        if q.get("figureRef"):
            needed.add(int(q["figureRef"]))
        for r in q.get("figureRefs") or []:
            needed.add(int(r))
    for q in ppl_qs:
        if q.get("figureRef"):
            needed.add(int(q["figureRef"]))
        for m in re.findall(r"Refer to [Ff]igure[s]?\s+([0-9][0-9\s,and\-]{0,16})", q.get("text", "")):
            raw = re.sub(r"(\d)\s+(\d)", r"\1\2", m)
            for n in re.findall(r"\d+", raw):
                ni = int(n)
                if 1 <= ni <= 99:
                    needed.add(ni)

    fmap_path = PPL_CPL_OUT / "figure_map.json"
    fmap = json.loads(fmap_path.read_text(encoding="utf-8")) if fmap_path.exists() else {}
    existing = {
        int(m.group(1))
        for p in PPL_CPL_OUT.glob("figure_*.jpg")
        if (m := re.match(r"figure_(\d+)\.jpg$", p.name))
    }
    missing = sorted(needed - existing)
    print(f"[PPL/CPL Figs] Needed={len(needed)} Existing={len(existing)} Missing={missing}", flush=True)

    extracted: dict[int, int] = {}
    still_missing: list[int] = []

    if missing and ppl_pdf.exists():
        doc = fitz.open(str(ppl_pdf))
        # Build appendix figure -> page index map (Appendix 2 starts after page 180)
        fig_pages: dict[int, int] = {}
        for pno in range(180, len(doc)):
            t = doc[pno].get_text("text")
            for m in re.finditer(r"Figure\s+(\d{1,2})\s*[.\-—–]", t):
                n = int(m.group(1))
                fig_pages.setdefault(n, pno)
            # OCR-tolerant Figure 11 match ("Figure 1l", "Figure Il")
            if 11 not in fig_pages and re.search(r"Figure\s+[1lI][1lI]\s*[.\-—–]", t):
                fig_pages[11] = pno

        for n in missing:
            if n in fig_pages:
                pno = fig_pages[n]
                dst = PPL_CPL_OUT / f"figure_{n}.jpg"
                sz = _save_page_jpeg(doc[pno], dst, dpi=160, quality=84)
                fmap[str(n)] = pno + 1
                extracted[n] = pno + 1
                print(f"  [PPL PDF] figure_{n}.jpg <- p.{pno+1} ({sz/1024:.1f} KB)", flush=True)
            else:
                still_missing.append(n)
        doc.close()

    # Fallback check inside CPL PDF appendix (pages 280..317 if any figures appended there)
    if still_missing and cpl_pdf.exists():
        doc_c = fitz.open(str(cpl_pdf))
        remaining = []
        for n in still_missing:
            found_p = None
            pat = re.compile(rf"Figure\s+{n}\s*[.\-—–]")
            for pno in range(0, len(doc_c)):
                t = doc_c[pno].get_text("text")
                if pat.search(t) and "Refer to" not in t[:t.find(f"Figure {n}") + 15][-20:]:
                    # Ensure it's a diagram caption, not a question stem
                    if "Answer" not in t[:300] and len(t) < 1200:
                        found_p = pno
                        break
            if found_p is not None:
                dst = PPL_CPL_OUT / f"figure_{n}.jpg"
                sz = _save_page_jpeg(doc_c[found_p], dst, dpi=160, quality=84)
                fmap[str(n)] = found_p + 1
                extracted[n] = found_p + 1
                print(f"  [CPL PDF] figure_{n}.jpg <- p.{found_p+1} ({sz/1024:.1f} KB)", flush=True)
            else:
                remaining.append(n)
        still_missing = remaining
        doc_c.close()

    # Sort figure_map numerically
    sorted_map = {str(k): fmap[str(k)] for k in sorted(int(x) for x in fmap.keys())}
    fmap_path.write_text(json.dumps(sorted_map, indent=2), encoding="utf-8")
    return {"needed": len(needed), "extracted": extracted, "still_missing": still_missing}


def extract_ir_supplement_figures(ir_pdf: Path, dpi: int = 125, quality: int = 76) -> dict:
    doc = fitz.open(str(ir_pdf))
    print(f"[IR Supplement] Opened {ir_pdf.name} ({len(doc)} pages)", flush=True)

    # Parse TOC pages (7..13) for Figure N.—Title ... printed_page
    toc_entries: dict[int, tuple[str, int]] = {}
    for pno in range(5, min(14, len(doc))):
        t = doc[pno].get_text("text")
        for m in re.finditer(r"Figure\s+(\d+)\.[—\-–]\s*(.+?)\.{3,}\s*(\d+)", t):
            fig_n = int(m.group(1))
            title = re.sub(r"\s+", " ", m.group(2)).strip()
            printed_pg = int(m.group(3))
            toc_entries.setdefault(fig_n, (title, printed_pg))

    # Calibrate PDF page offset using the first few printed TOC figures found in body
    offsets: list[int] = []
    for fig_n, (title, printed_pg) in sorted(toc_entries.items())[:25]:
        pat = re.compile(rf"Figure\s+{fig_n}\.[—\-–]")
        for pno in range(max(14, printed_pg - 5), min(len(doc), printed_pg + 25)):
            if pat.search(doc[pno].get_text("text")):
                offsets.append((pno + 1) - printed_pg)
                break
    offset = max(set(offsets), key=offsets.count) if offsets else 12
    print(f"  Parsed {len(toc_entries)} TOC entries | calibrated PDF page offset = +{offset}", flush=True)

    # Scan Appendix 2 body for exact Figure N headings to catch any offset drift or missing TOC items
    heading_pages: dict[int, int] = {}
    for pno in range(40, len(doc)):
        t = doc[pno].get_text("text")
        for m in re.finditer(r"Figure\s+(\d{1,3})\.[—\-–]", t):
            n = int(m.group(1))
            heading_pages.setdefault(n, pno)

    IR_OUT.mkdir(parents=True, exist_ok=True)
    all_figs = sorted(set(toc_entries.keys()) | set(heading_pages.keys()))
    manifest_figs: dict[str, dict] = {}
    total_bytes = 0

    for n in all_figs:
        title, printed_pg = toc_entries.get(n, (f"IR Supplement Figure {n}", 0))
        if n in heading_pages:
            pno = heading_pages[n]
        elif printed_pg > 0:
            pno = min(len(doc) - 1, max(0, printed_pg + offset - 1))
        else:
            continue
        dst = IR_OUT / f"figure_{n}.jpg"
        sz = _save_page_jpeg(doc[pno], dst, dpi=dpi, quality=quality)
        total_bytes += sz
        manifest_figs[str(n)] = {
            "title": title,
            "page": pno + 1,
            "file": f"/faa-figures/ir/figure_{n}.jpg",
        }

    doc.close()
    manifest = {
        "source": "FAA-CT-8080-3F Airman Knowledge Testing Supplement for Instrument Rating (2017)",
        "count": len(manifest_figs),
        "total_mb": round(total_bytes / (1024 * 1024), 2),
        "figures": manifest_figs,
    }
    (IR_OUT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"  Saved {len(manifest_figs)} IR figures -> {IR_OUT} ({manifest['total_mb']} MB total)", flush=True)
    return {"count": len(manifest_figs), "total_mb": manifest["total_mb"]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--part", choices=["all", "ppl-cpl", "ir"], default="all")
    parser.add_argument("--ir-dpi", type=int, default=125)
    parser.add_argument("--ir-quality", type=int, default=76)
    args = parser.parse_args()

    res = {}
    if args.part in ("all", "ppl-cpl"):
        res["ppl_cpl"] = extract_missing_ppl_cpl_figures(PPL_PDF_DEFAULT, CPL_PDF_DEFAULT)
    if args.part in ("all", "ir"):
        res["ir"] = extract_ir_supplement_figures(IR_SUPP_PDF_DEFAULT, dpi=args.ir_dpi, quality=args.ir_quality)
    print("\n=== FIGURE EXTRACTION SUMMARY ===")
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
