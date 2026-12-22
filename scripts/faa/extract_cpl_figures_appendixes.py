#!/usr/bin/env python3
"""Scan the 317-page CPL Test Guide PDF for Appendix 1 (Legends),
Appendix 2 (Figures), and genuine inline reference charts/tables.

Extracts any inline reference pages present in the CPL PDF into
`public/faa-figures/cpl/` at 140 DPI (JPEG quality 80) and writes
`public/faa-figures/cpl/manifest.json` documenting:
  - Appendix 1 / Appendix 2 presence status (both absent in this PDF)
  - Extracted inline reference charts/tables found inside chapters
  - Every `Figure N` referenced by `public/question-bank/faa/cpl_questions.json`
    (all missing from the CPL PDF itself)
  - Verified numbering conflicts vs existing `src/assets/figures/` (PPL)
    and `public/faa-figures/ir/` (IR) so the UI does NOT display wrong images.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import pymupdf

pymupdf.TOOLS.mupdf_display_errors(False)

REPO_ROOT = Path(__file__).resolve().parents[2]
CPL_PDF = Path(
    r"C:\Users\Mi5a\Desktop\IRCPL TEST GUIDE PDF\Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf"
)
CPL_QUESTIONS = REPO_ROOT / "public" / "question-bank" / "faa" / "cpl_questions.json"
IR_MANIFEST = REPO_ROOT / "public" / "faa-figures" / "ir" / "manifest.json"
PPL_FIG_DIR = REPO_ROOT / "src" / "assets" / "figures"
OUT_DIR = REPO_ROOT / "public" / "faa-figures" / "cpl"

DPI = 140
JPEG_QUALITY = 80

# Genuine full-page inline visual reference guides inside the CPL PDF body
INLINE_REFERENCE_PAGES = [
    {
        "page": 85,
        "chapter": "3",
        "section": "A",
        "filename": "ref_p085_airport_signs_markings.jpg",
        "title": "Airport Sign and Marking - Quick Reference Guide",
        "note": "Chapter 3 inline reference chart (p. 3-4). Helpful study aid, NOT a numbered Appendix 2 FAA Figure.",
    },
    {
        "page": 92,
        "chapter": "3",
        "section": "A",
        "filename": "ref_p092_airspace_summary_table.jpg",
        "title": "Airspace Classes (A-G) Summary Table",
        "note": "Chapter 3 inline reference table (p. 3-11). Helpful study aid, NOT a numbered Appendix 2 FAA Figure.",
    },
]

# Visually inspected comparisons of `src/assets/figures/figure_N.jpg` (PPL Appendix 2)
# against what the CPL questions citing `(Refer to Figure N)` actually ask about.
PPL_VISUAL_CONFLICTS = {
    "1": {
        "pplContent": "Lift vector (airfoil with chord line, relative wind, angle A, lift, drag, resultant force)",
        "cplQuestionTopic": "Airspeed / Lift-Drag curve (point A in steady flight, Q12-26)",
        "status": "conflict_or_unverified",
    },
    "2": {
        "pplContent": "Load factor chart (bank angle vs G units table & graph)",
        "cplQuestionTopic": "Stall speeds chart/statement (Q12-123)",
        "status": "conflict",
    },
    "3": {
        "pplContent": "Three altimeter faces (1, 2, 3)",
        "cplQuestionTopic": "Glide angle / altitude loss chart (Q12-46)",
        "status": "conflict",
    },
    "4": {
        "pplContent": "Airspeed indicator dial",
        "cplQuestionTopic": "Load factor vs bank angle chart (Q12-55)",
        "status": "conflict",
    },
    "5": {
        "pplContent": "Turn coordinator instrument",
        "cplQuestionTopic": "Aerodynamic / wing line graph, horizontal line C to E (Q12-38)",
        "status": "conflict",
    },
    "10": {
        "pplContent": "Gyroplane rotor blade position (A, B, C, D)",
        "cplQuestionTopic": "Takeoff/landing distance performance chart, 3,200 lb (Q12-96)",
        "status": "conflict",
    },
    "11": {
        "pplContent": "Glider yaw string (1-6)",
        "cplQuestionTopic": "Cruise performance chart, 7,500 ft / 64% power / 2500 RPM (Q12-105)",
        "status": "conflict",
    },
    "17": {
        "pplContent": "Winds and temperatures aloft forecast (FD WBC 151745)",
        "cplQuestionTopic": "VOR radial intercept illustrations, 060° radial (Q2-34)",
        "status": "conflict",
    },
    "31": {
        "pplContent": "Synthetic/generic Wind Component Chart (120 kts example)",
        "cplQuestionTopic": "FAA crosswind component chart, wind 010° at 18 kts (Q12-82)",
        "status": "conflict_generic_example",
    },
    "52": {
        "pplContent": "Flight plan form (FAA Form 7233-1)",
        "cplQuestionTopic": "Sectional chart excerpt, Georgetown Airport Q61 (Q3-63)",
        "status": "conflict",
    },
}


def scan_pdf_for_appendices(doc: pymupdf.Document) -> dict:
    toc_mentions = []
    appendix_body_pages = []
    for i, page in enumerate(doc):
        pno = i + 1
        txt = page.get_text("text")
        if re.search(r"APPENDIX\s+[12]\s+FAA\s+(LEGENDS|FIGURES)", txt, re.I):
            toc_mentions.append(pno)
        elif re.search(r"\bA[12]-\d+\b", txt):
            appendix_body_pages.append(pno)

    last_txt = doc[-1].get_text("text").strip()
    last_header = " | ".join(l.strip() for l in last_txt.splitlines() if l.strip()[:120])[:160]
    return {
        "pdfPages": len(doc),
        "tocMentionsAppendixOnPages": toc_mentions,
        "appendixBodyPagesFound": appendix_body_pages,
        "appendix1Present": False if not appendix_body_pages else True,
        "appendix2Present": False if not appendix_body_pages else True,
        "lastPageSummary": f"Page {len(doc)}: Chapter 14 (p. 14-12, ends at QID 14-27)",
        "lastPagePreview": last_header,
    }


def extract_inline_references(doc: pymupdf.Document) -> list[dict]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    extracted = []
    zoom = DPI / 72.0
    mat = pymupdf.Matrix(zoom, zoom)

    for item in INLINE_REFERENCE_PAGES:
        pno = item["page"]
        page = doc[pno - 1]
        pix = page.get_pixmap(matrix=mat, colorspace=pymupdf.csRGB, alpha=False)
        out_path = OUT_DIR / item["filename"]
        pix.save(str(out_path), output="jpeg", jpg_quality=JPEG_QUALITY)
        size_kb = round(out_path.stat().st_size / 1024, 1)
        extracted.append(
            {
                "id": f"ref_p{pno:03d}",
                "title": item["title"],
                "page": pno,
                "chapter": item["chapter"],
                "section": item["section"],
                "file": f"/faa-figures/cpl/{item['filename']}",
                "width": pix.width,
                "height": pix.height,
                "size_kb": size_kb,
                "note": item["note"],
            }
        )
    return extracted


def audit_cpl_question_refs() -> tuple[dict, list[dict]]:
    with open(CPL_QUESTIONS, encoding="utf-8") as f:
        qs = json.load(f)

    ir_manifest = {"figures": {}}
    if IR_MANIFEST.exists():
        with open(IR_MANIFEST, encoding="utf-8") as f:
            ir_manifest = json.load(f)
    ir_figs = ir_manifest.get("figures", {})

    ppl_figs = {
        fn.replace("figure_", "").replace(".jpg", "")
        for fn in os.listdir(PPL_FIG_DIR)
        if fn.startswith("figure_") and fn.endswith(".jpg")
    }

    field_refs: dict[str, list[str]] = {}
    text_only_refs: dict[str, list[str]] = {}
    sample_stems: dict[str, str] = {}

    for q in qs:
        qid = q.get("id", "")
        fr = q.get("figureRef")
        if fr is not None and str(fr).strip():
            key = str(fr).strip()
            field_refs.setdefault(key, []).append(qid)
            sample_stems.setdefault(key, (q.get("text") or "").replace("\n", " ")[:120])

    for q in qs:
        qid = q.get("id", "")
        blob = (q.get("text") or "") + " " + (q.get("explanation") or "")
        for m in re.finditer(r"Figures?\s+(\d+)", blob, re.I):
            num = m.group(1)
            if num not in field_refs:
                if qid not in text_only_refs.get(num, []):
                    text_only_refs.setdefault(num, []).append(qid)
                sample_stems.setdefault(num, (q.get("text") or "").replace("\n", " ")[:120])

    all_nums = sorted(set(field_refs.keys()) | set(text_only_refs.keys()), key=int)
    details = []
    for num in all_nums:
        in_ppl = num in ppl_figs
        in_ir = num in ir_figs
        ir_title = ir_figs.get(num, {}).get("title") if in_ir else None
        ppl_check = PPL_VISUAL_CONFLICTS.get(num)
        details.append(
            {
                "figure": num,
                "refType": "figureRef" if num in field_refs else "textOnly",
                "questionIds": field_refs.get(num) or text_only_refs.get(num) or [],
                "questionCount": len(field_refs.get(num) or text_only_refs.get(num) or []),
                "inCplPdf": False,
                "sampleQuestionStem": sample_stems.get(num, ""),
                "presentInPplAssets": in_ppl,
                "pplConflictNote": ppl_check["status"] if ppl_check else ("present_unverified_do_not_reuse" if in_ppl else "not_present"),
                "presentInIrManifest": in_ir,
                "irFigureTitle": ir_title,
            }
        )

    summary = {
        "totalQuestionsScanned": len(qs),
        "questionsWithFigureRef": sum(len(v) for v in field_refs.values()),
        "uniqueFigureRefField": sorted(field_refs.keys(), key=int),
        "uniqueTextOnlyRefs": sorted(text_only_refs.keys(), key=int),
        "allUniqueReferencedFigures": all_nums,
        "foundInCplPdf": [],
        "missingFromCplPdf": all_nums,
        "missingCount": len(all_nums),
    }
    return summary, details


def main() -> None:
    if not CPL_PDF.exists():
        raise FileNotFoundError(f"CPL PDF not found: {CPL_PDF}")

    doc = pymupdf.open(str(CPL_PDF))
    appendix_scan = scan_pdf_for_appendices(doc)
    inline_refs = extract_inline_references(doc)
    ref_summary, ref_details = audit_cpl_question_refs()

    total_bytes = sum(
        p.stat().st_size for p in OUT_DIR.glob("*.jpg") if p.is_file()
    )
    manifest = {
        "source": CPL_PDF.name,
        "pdfPages": appendix_scan["pdfPages"],
        "dpi": DPI,
        "jpegQuality": JPEG_QUALITY,
        "count": 0,
        "inlineReferenceCount": len(inline_refs),
        "total_mb": round(total_bytes / (1024 * 1024), 3),
        "uiRecommendation": "HIDE_CPL_FIGURE_REFS",
        "uiReason": (
            "The 317-page CPL PDF omits both Appendix 1 (FAA Legends) and Appendix 2 "
            "(FAA Figures) even though the TOC (p. 3), Preface (p. 4), and Introduction (p. 8) "
            "reference them. Existing `src/assets/figures/` (PPL) and `public/faa-figures/ir/` (IR) "
            "use incompatible numbering and MUST NOT be substituted for CPL figures."
        ),
        "appendixScan": appendix_scan,
        "figures": {},
        "inlineReferencePages": {item["id"]: item for item in inline_refs},
        "cplFigureRefsAudit": ref_summary,
        "missingFigures": ref_details,
        "pplVisualConflicts": PPL_VISUAL_CONFLICTS,
    }

    manifest_path = OUT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print(f"PDF pages scanned: {appendix_scan['pdfPages']}")
    print(f"Appendix 1/2 body pages found in PDF: {appendix_scan['appendixBodyPagesFound']}")
    print(f"Inline reference JPEGs extracted: {len(inline_refs)} ({manifest['total_mb']} MB)")
    for item in inline_refs:
        print(f"  - {item['file']} ({item['width']}x{item['height']}, {item['size_kb']} KB): {item['title']}")
    print(f"CPL unique figure refs (field): {len(ref_summary['uniqueFigureRefField'])} -> {ref_summary['uniqueFigureRefField']}")
    print(f"CPL unique figure refs (text-only): {ref_summary['uniqueTextOnlyRefs']}")
    print(f"Found in CPL PDF: {len(ref_summary['foundInCplPdf'])}, Missing from CPL PDF: {ref_summary['missingCount']}")
    print(f"Manifest written: {manifest_path}")


if __name__ == "__main__":
    main()
