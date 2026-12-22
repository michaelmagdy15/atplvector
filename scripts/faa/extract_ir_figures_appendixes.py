#!/usr/bin/env python3
"""
Extract Appendix 2 Legend pages (L-1..L-28) and missing inline chapter figures
from the Jeppesen Instrument Rating FAA Airmen Knowledge Test Guide PDF into
`public/faa-figures/ir/`, preserving all existing 2017 FAA-CT-8080-3F figures.

Outputs:
  - public/faa-figures/ir/legend_1.jpg .. legend_28.jpg (130 DPI, JPEG q78)
  - public/faa-figures/ir/figure_<N>.jpg (ONLY for N NOT already present)
  - Updated public/faa-figures/ir/manifest.json with:
      * existing `figures` entries preserved untouched
      * new `figures_from_testguide` metadata & extracted files
      * new `legends` section (L-1..L-28)
      * updated `count`, `figure_count`, `legend_count`, `total_mb`
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import fitz
import numpy as np
from rapidocr_onnxruntime import RapidOCR

fitz.TOOLS.mupdf_display_errors(False)
sys.stdout.reconfigure(encoding="utf-8")

REPO_ROOT = Path(__file__).resolve().parents[2]
IR_PDF = Path(
    r"C:\Users\Mi5a\Desktop\IRCPL TEST GUIDE PDF\pdf-instrument-rating-faa-airmen-knowledge-testguide_compress_2.pdf"
)
IR_OUT = REPO_ROOT / "public" / "faa-figures" / "ir"
MANIFEST_PATH = IR_OUT / "manifest.json"
IR_QS_PATH = REPO_ROOT / "public" / "question-bank" / "faa" / "ir_questions.json"

DPI = 130
JPEG_QUALITY = 78

# Verified Appendix 2 Legend Information pages (printed L-1..L-28 -> PDF pages 401..428)
LEGEND_START_PDF_PAGE = 401  # 1-indexed
LEGEND_END_PDF_PAGE = 428    # 1-indexed inclusive

LEGEND_TITLES: dict[int, str] = {
    1: "Legend Information — Abbreviations",
    2: "Directory Legend — Sample",
    3: "Directory Legend",
    4: "Directory Legend — Facilities & Services",
    5: "Directory Legend — Fuel Codes & Services",
    6: "Directory Legend — FAA Inspection & Lighting",
    7: "Directory Legend — Runway Declared Distance Information",
    8: "Directory Legend — Terminal Services",
    9: "Directory Legend — Weather & Inflight Advisories",
    10: "Terms / Landing Minima Data",
    11: "Terms / Landing Minima Data — Copter Minima",
    12: "General Info",
    13: "General Info — Abbreviations",
    14: "Instrument Approach Procedures (Charts) Legend",
    15: "Instrument Approach Procedures (Charts) Legend (cont.)",
    16: "Instrument Takeoff Procedure Charts & Rate-of-Climb Table",
    17: "Instrument Approach Procedures Legend — Planview / Profile",
    18: "Airport Diagram / Airport Sketch Legend",
    19: "Approach Lighting Systems — United States",
    20: "Approach Lighting Systems — United States (cont.)",
    21: "Rate of Descent Table",
    22: "Inoperative Components or Visual Aids Table",
    23: "PAPI / Visual Glideslope Indicators & Panels",
    24: "Air Traffic Services and Airspace Information",
    25: "Military Training Routes (MTR) & Cruising Altitudes (U.S.)",
    26: "Air Navigation Radio Aids",
    27: "Enroute Low-Altitude Chart Legend",
    28: "Temperature Conversion Chart",
}

# Approximate chapter start PDF pages (1-indexed) from PDF TOC
CHAPTER_START_PDF: dict[int, int] = {
    1: 11,
    2: 23,
    3: 108,
    4: 142,
    5: 151,
    6: 179,
    7: 187,
    8: 223,
    9: 253,
    10: 309,
    11: 369,
}


def save_page_jpeg(page: fitz.Page, out_path: Path, dpi: int = DPI, quality: int = JPEG_QUALITY) -> int:
    pix = page.get_pixmap(dpi=dpi, alpha=False)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pix.save(str(out_path), output="jpeg", jpg_quality=quality)
    return out_path.stat().st_size


def ocr_header_text(page: fitz.Page, ocr: RapidOCR, y_frac: float = 0.12) -> str:
    r = page.rect
    clip = fitz.Rect(0, 0, r.width, r.height * y_frac)
    pix = page.get_pixmap(dpi=100, clip=clip, alpha=False)
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    res, _ = ocr(arr)
    if not res:
        return ""
    return " ".join(item[1] for item in res)


def find_printed_page_pdf(
    doc: fitz.Document,
    ocr: RapidOCR,
    target_ch: int,
    target_pg: int,
    cache: dict[tuple[int, int], int],
) -> int | None:
    """Find the 1-indexed PDF page whose header matches `<target_ch>-<target_pg>`."""
    key = (target_ch, target_pg)
    if key in cache:
        return cache[key]

    base = CHAPTER_START_PDF.get(target_ch)
    if not base:
        return None
    guess = base + target_pg - 1
    ch_end = CHAPTER_START_PDF.get(target_ch + 1, 386) - 1

    # Search guess first, then small window around guess (handles slight chapter offsets)
    candidates = [guess]
    for delta in (1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6):
        c = guess + delta
        if base <= c <= ch_end:
            candidates.append(c)

    target_re = re.compile(rf"(?<!\d){target_ch}\s*[-–—]\s*{target_pg}(?!\d)")
    for pdf_p1 in candidates:
        if pdf_p1 < 1 or pdf_p1 > len(doc):
            continue
        hdr = ocr_header_text(doc[pdf_p1 - 1], ocr, y_frac=0.10)
        if target_re.search(hdr):
            cache[key] = pdf_p1
            return pdf_p1

    # Fallback: direct guess only if within chapter bounds
    return None


def parse_missing_figure_citations(existing_figs: set[int]) -> dict[int, tuple[int, int]]:
    """
    Parse `Refer to figure(s) ... on page X-Y` from ir_questions.json.
    Returns {fig_num: (ch, printed_page)} for figures NOT already in existing_figs.
    """
    if not IR_QS_PATH.exists():
        return {}
    qs = json.loads(IR_QS_PATH.read_text(encoding="utf-8"))
    mapping: dict[int, tuple[int, int]] = {}

    # Simple single-figure citation: "Refer to figure 8 on page 9-47"
    pat_single = re.compile(
        r"Refer to [Ff]igure\s+(\d{1,3})\s+on\s+page\s+(\d{1,2})\s*[-–—]\s*(\d{1,3})"
    )
    # Multi-figure citation on single page: "Refer to figures 139 and 140 on page 8-22"
    pat_multi_single_pg = re.compile(
        r"Refer to [Ff]igures?\s+([0-9A-Za-z,\s]+?)\s+on\s+page\s+(\d{1,2})\s*[-–—]\s*(\d{1,3})"
    )

    for q in qs:
        txt = q.get("text", "") or ""
        for m in pat_single.finditer(txt):
            fnum, ch, pg = int(m.group(1)), int(m.group(2)), int(m.group(3))
            if fnum not in existing_figs and fnum not in mapping:
                mapping[fnum] = (ch, pg)
        for m in pat_multi_single_pg.finditer(txt):
            figs_raw, ch, pg = m.group(1), int(m.group(2)), int(m.group(3))
            if "and page" in figs_raw.lower() or "through" in txt[m.end():m.end()+15].lower():
                continue
            for n_str in re.findall(r"(?<!\d)(\d{1,3})(?!\d)", figs_raw):
                fnum = int(n_str)
                if 1 <= fnum <= 300 and fnum not in existing_figs and fnum not in mapping:
                    mapping[fnum] = (ch, pg)

    return dict(sorted(mapping.items()))


def main() -> None:
    if not IR_PDF.exists():
        raise FileNotFoundError(f"Source PDF not found: {IR_PDF}")

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    existing_figures: dict = manifest.get("figures", {})
    existing_fig_nums = {int(k) for k in existing_figures.keys()}

    print(f"[IR Figures] Existing figures in manifest: {len(existing_figures)}")
    doc = fitz.open(str(IR_PDF))
    print(f"[IR Figures] Opened PDF: {len(doc)} pages")

    # 1. Extract all 28 Appendix 2 Legend pages (L-1..L-28, PDF pages 401..428)
    legends: dict[str, dict] = {}
    legend_bytes = 0
    for idx, pdf_p1 in enumerate(range(LEGEND_START_PDF_PAGE, LEGEND_END_PDF_PAGE + 1), start=1):
        out_name = f"legend_{idx}.jpg"
        out_path = IR_OUT / out_name
        sz = save_page_jpeg(doc[pdf_p1 - 1], out_path, dpi=DPI, quality=JPEG_QUALITY)
        legend_bytes += sz
        legends[str(idx)] = {
            "label": f"L-{idx}",
            "title": LEGEND_TITLES.get(idx, f"Legend L-{idx}"),
            "page": pdf_p1,
            "file": f"/faa-figures/ir/{out_name}",
        }
    print(
        f"[IR Figures] Extracted {len(legends)} Appendix 2 legends "
        f"(L-1..L-28, {legend_bytes / (1024*1024):.2f} MB)"
    )

    # 2. Extract missing inline chapter figures referenced in ir_questions.json
    missing_citations = parse_missing_figure_citations(existing_fig_nums)
    print(f"[IR Figures] Missing single-page figure citations found in ir_questions.json: {len(missing_citations)}")

    ocr = RapidOCR()
    hdr_cache: dict[tuple[int, int], int] = {}
    extracted_extra: dict[str, dict] = {}
    unresolved_extra: list[dict] = []

    for fnum, (ch, pg) in missing_citations.items():
        pdf_p1 = find_printed_page_pdf(doc, ocr, ch, pg, hdr_cache)
        if pdf_p1 is None:
            unresolved_extra.append({"figure": fnum, "printed_page": f"{ch}-{pg}"})
            print(f"  [MISS] Fig {fnum} (expected {ch}-{pg}): header not confirmed")
            continue
        out_name = f"figure_{fnum}.jpg"
        out_path = IR_OUT / out_name
        if out_path.exists():
            # Safety: never overwrite an existing file
            continue
        sz = save_page_jpeg(doc[pdf_p1 - 1], out_path, dpi=DPI, quality=JPEG_QUALITY)
        extracted_extra[str(fnum)] = {
            "title": f"Jeppesen IR Test Guide Figure {fnum} (p. {ch}-{pg})",
            "page": pdf_p1,
            "printed_page": f"{ch}-{pg}",
            "source": "Jeppesen Instrument Rating FAA Airmen Knowledge Test Guide (inline chapter figure)",
            "file": f"/faa-figures/ir/{out_name}",
        }
        print(f"  [OK] figure_{fnum}.jpg <- PDF p.{pdf_p1} ({ch}-{pg}, {sz/1024:.1f} KB)")

    doc.close()

    # 3. Merge into manifest.json (preserve every existing figure entry untouched)
    merged_figures = dict(existing_figures)
    for k, v in sorted(extracted_extra.items(), key=lambda kv: int(kv[0])):
        if k not in merged_figures:
            merged_figures[k] = v

    # Sort figures numerically by key
    merged_figures = dict(sorted(merged_figures.items(), key=lambda kv: int(kv[0])))

    # Recompute exact disk totals
    all_jpgs = list(IR_OUT.glob("*.jpg"))
    total_bytes = sum(p.stat().st_size for p in all_jpgs)
    total_mb = round(total_bytes / (1024 * 1024), 2)

    updated_manifest = {
        "source": manifest.get(
            "source",
            "FAA-CT-8080-3F Airman Knowledge Testing Supplement for Instrument Rating (2017)",
        ),
        "legends_source": "Jeppesen Instrument Rating FAA Airmen Knowledge Test Guide — Appendix 2: Legend Information (L-1 to L-28, PDF pp. 401-428)",
        "figure_count": len(merged_figures),
        "original_supplement_count": len(existing_figures),
        "added_inline_figure_count": len(extracted_extra),
        "legend_count": len(legends),
        "count": len(merged_figures) + len(legends),
        "total_mb": total_mb,
        "unresolved_inline_citations": unresolved_extra,
        "figures": merged_figures,
        "legends": legends,
    }
    MANIFEST_PATH.write_text(json.dumps(updated_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        f"[IR Figures] DONE — figures={len(merged_figures)} "
        f"(orig={len(existing_figures)} + added={len(extracted_extra)}), "
        f"legends={len(legends)}, total_files={len(all_jpgs)}, total_mb={total_mb}, "
        f"unresolved={len(unresolved_extra)}"
    )


if __name__ == "__main__":
    main()
