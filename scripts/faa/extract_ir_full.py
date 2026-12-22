#!/usr/bin/env python3
"""
Full reproducible extractor for the Jeppesen Instrument Rating FAA Airmen Knowledge
Test Guide (2006, JS312401-015, 429 scanned image pages, no embedded text layer).

Pipeline:
1. Uses per-page Tesseract 5 TSV word bounding boxes (at 200 DPI grayscale).
   If a TSV cache exists (--cache-dir), reads it directly for fast (<2s) reproducible
   parsing; otherwise runs parallel Tesseract OCR automatically.
2. Detects each page's exact column gutter dynamically from the x-position of
   `X-Y. Answer` anchors (falling back to odd/even calibrated medians), cleanly
   separating the left question column from the right answer/explanation column.
3. Parses every question stem, options A/B/C, FAA subject code (`plt`), correct answer
   letter, full explanation, and `figureRef` (plus `figureRefs` when multiple figures
   are cited).
4. Maps exact official TOC chapters 1..11 from the PDF Table of Contents.
5. Writes `public/question-bank/faa/ir_questions.json` and runs a comprehensive audit
   including read-only cross-checking against `public/faa-figures/ir/manifest.json`.

Usage:
  python scripts/faa/extract_ir_full.py --audit
  python scripts/faa/extract_ir_full.py --cache-dir <dir> --out public/question-bank/faa/ir_questions.json --audit
"""

from __future__ import annotations

import argparse
import concurrent.futures
import csv
import json
import os
import re
import statistics
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

import fitz

sys.stdout.reconfigure(encoding="utf-8")

DEFAULT_PDF = Path(
    r"C:\Users\Mi5a\Desktop\IRCPL TEST GUIDE PDF\pdf-instrument-rating-faa-airmen-knowledge-testguide_compress_2.pdf"
)
DEFAULT_OUT = Path("public/question-bank/faa/ir_questions.json")
DEFAULT_MANIFEST = Path("public/faa-figures/ir/manifest.json")
DEFAULT_CACHE = Path(
    r"C:\Users\Mi5a\.gemini\antigravity\brain\1b68b684-3b0e-4542-8818-539bfc3aab24\scratch\ir_ocr_cache"
)

# Exact official chapter titles from PDF pages 8-9 (Table of Contents, pp. vi-vii)
IR_CATEGORIES: dict[str, str] = {
    "1": "Building Professional Experience",
    "2": "Principles of Instrument Flight",
    "3": "The Flight Environment",
    "4": "Departure",
    "5": "Enroute",
    "6": "Arrival",
    "7": "Approach",
    "8": "Instrument Approaches",
    "9": "Meteorology",
    "10": "IFR Flight Considerations",
    "11": "Federal Aviation Regulations",
}

CHAPTER_HEADER_NAMES = (
    r"Building Professional Experience|"
    r"Principles of Instrument Flight|"
    r"The Flight Environment|"
    r"Departure|"
    r"Enroute|"
    r"Arrival|"
    r"Approach|"
    r"Instrument Approaches|"
    r"Meteorology|"
    r"IFR Flight Considerations|"
    r"Federal Aviation Regulations|"
    r"Legend Information|"
    r"Subject Matter Knowledge Codes"
)

CHAPTER_HEADER_RE = re.compile(
    rf"^(?:CHAPTER\s+\d+|SECTION\s+[A-Z]\b.*|(?:{CHAPTER_HEADER_NAMES})\s*(?:\d{{1,2}}-\d{{1,3}})?|\d{{1,2}}-\d{{1,3}}\s+(?:{CHAPTER_HEADER_NAMES}))\s*$",
    re.I,
)

# Pages containing questions/answers (Ch 1 starts PDF p.19; Ch 11 ends PDF p.385; Appendix 2 legends start p.402)
FIRST_CONTENT_PAGE = 18
LAST_CONTENT_PAGE = 390

# Light, safe OCR cleanup (preserve numbers, wrong answers, and aviation abbreviations)
OCR_FIXES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\btl1e\b"), "the"),
    (re.compile(r"\bth\.e\b"), "the"),
    (re.compile(r"\bpi1ot\b"), "pilot"),
    (re.compile(r"\bPi1ot\b"), "Pilot"),
    (re.compile(r"\ba1titude\b"), "altitude"),
    (re.compile(r"\bweatl1er\b"), "weather"),
    (re.compile(r"\bf1ight\b"), "flight"),
    (re.compile(r"\bcontro1\b"), "control"),
    (re.compile(r"\bwi11\b"), "will"),
    (re.compile(r"\bwhic11\b"), "which"),
    (re.compile(r"\bwl1ich\b"), "which"),
    (re.compile(r"\bshou1d\b"), "should"),
    (re.compile(r"\bcou1d\b"), "could"),
    (re.compile(r"\bwou1d\b"), "would"),
    (re.compile(r"\b1and\b"), "land"),
    (re.compile(r"\b1ow\b"), "low"),
    (re.compile(r"\b1eft\b"), "left"),
    (re.compile(r"\b1evel\b"), "level"),
    (re.compile(r"\b1imit\b"), "limit"),
    (re.compile(r"\b1ine\b"), "line"),
    (re.compile(r"\b1ight\b"), "light"),
    (re.compile(r"\b1ocal\b"), "local"),
    (re.compile(r"\b1eg\b"), "leg"),
    (re.compile(r"\bAirp1ane\b"), "Airplane"),
    (re.compile(r"\bairp1ane\b"), "airplane"),
    (re.compile(r"\b(\d)\s+0\s*°"), r"\g<1>0°"),
    (re.compile(r"\b([Ff]igure)\s+(\d)\s+(\d)(?!\d)"), r"\1 \2\3"),
    (re.compile(r"\b([Ff]igure)\s+(\d)\s+(\d)\s+(\d)(?!\d)"), r"\1 \2\3\4"),
    (re.compile(r"\b([Ff]igure)\s+1l\b"), r"\1 11"),
    (re.compile(r"\b([Ff]igure)\s+l(\d)\b"), r"\1 1\2"),
    (re.compile(r"\bft\s*/\s*min\b", re.I), "ft/min"),
    (re.compile(r"\b(\d+)\s+\.\s*(\d+)\b"), r"\1.\2"),
]

# Subject code token like H931, J11, A01, I20, H982, or OCR variants (120, Jol, Bll)
SUBJ_CODE_RE = re.compile(r"^[A-Z0-9][A-Za-z0-9]{1,5}(?:,\s*[A-Z0-9][A-Za-z0-9]{1,5})*$")


def normalize_subj_code(code: str) -> str:
    """Fix common Tesseract OCR confusions in FAA Knowledge Test subject codes."""
    if not code:
        return ""
    tokens: list[str] = []
    for raw in re.split(r"[,;\s]+", code.strip()):
        t = raw.strip().rstrip(".,")
        if not t:
            continue
        # Leading '1' before two digits in Ch 9 weather codes is almost always 'I' (e.g., 120 -> I20)
        if re.match(r"^1\d{2}$", t):
            t = "I" + t[1:]
        # Uppercase single leading letter + fix o/O->0 and l/I->1 in numeric suffix
        if len(t) >= 2 and t[0].isalpha():
            prefix = t[0].upper()
            rest = t[1:].replace("o", "0").replace("O", "0").replace("l", "1").replace("I", "1")
            if rest.isdigit():
                t = prefix + rest
        tokens.append(t)
    return ", ".join(tokens)


def _ocr_single_page(args: tuple[int, bytes, Path]) -> int:
    pno, png_bytes, cache_dir = args
    tsv_path = cache_dir / f"p{pno+1:03d}.tsv"
    if tsv_path.exists() and tsv_path.stat().st_size > 0:
        return pno
    with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
        tf.write(png_bytes)
        tmp_png = tf.name
    try:
        proc = subprocess.run(
            ["tesseract", tmp_png, "stdout", "--psm", "3", "-l", "eng", "tsv"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60,
        )
        tsv_path.write_text(proc.stdout or "", encoding="utf-8")
    finally:
        try:
            os.unlink(tmp_png)
        except OSError:
            pass
    return pno


def ensure_ocr_cache(pdf_path: Path, cache_dir: Path, dpi: int = 200, workers: int = 20) -> None:
    cache_dir.mkdir(parents=True, exist_ok=True)
    doc = fitz.open(str(pdf_path))
    todo = [
        pno
        for pno in range(doc.page_count)
        if not (cache_dir / f"p{pno+1:03d}.tsv").exists()
        or (cache_dir / f"p{pno+1:03d}.tsv").stat().st_size == 0
    ]
    if not todo:
        doc.close()
        return
    print(f"OCRing {len(todo)} missing pages at {dpi} DPI...", flush=True)
    for start in range(0, len(todo), 60):
        batch = todo[start : start + 60]
        args_list = []
        for pno in batch:
            pix = doc[pno].get_pixmap(dpi=dpi, colorspace=fitz.csGRAY)
            args_list.append((pno, pix.tobytes("png"), cache_dir))
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            list(ex.map(_ocr_single_page, args_list))
    doc.close()


Word = tuple[int, int, int, int, str, float]  # left, top, right, bottom, text, conf


def load_page_words(tsv_path: Path) -> list[Word]:
    words: list[Word] = []
    if not tsv_path.exists():
        return words
    with open(tsv_path, encoding="utf-8", errors="replace") as f:
        reader = csv.DictReader(f, delimiter="\t")
        for row in reader:
            txt = (row.get("text") or "").strip()
            if not txt:
                continue
            try:
                conf = float(row.get("conf", -1))
                left = int(row["left"])
                top = int(row["top"])
                width = int(row["width"])
                height = int(row["height"])
            except (TypeError, ValueError):
                continue
            if conf < 0:
                continue
            words.append((left, top, left + width, top + height, txt, conf))
    return words


def group_words_into_lines(words: list[Word], y_tol: float = 11.0) -> list[tuple[int, str]]:
    """Group word boxes into visual horizontal lines sorted top-to-bottom.
    Returns list of (avg_top_y, line_text).
    """
    if not words:
        return []
    ws = sorted(words, key=lambda w: (0.5 * (w[1] + w[3]), w[0]))
    rows: list[list[Word]] = []
    row_y: list[float] = []
    for wd in ws:
        ym = 0.5 * (wd[1] + wd[3])
        if rows and abs(ym - row_y[-1]) <= y_tol:
            rows[-1].append(wd)
            row_y[-1] = sum(0.5 * (x[1] + x[3]) for x in rows[-1]) / len(rows[-1])
        else:
            rows.append([wd])
            row_y.append(ym)
    out: list[tuple[int, str]] = []
    for y, r in zip(row_y, rows):
        r.sort(key=lambda w: w[0])
        line = " ".join(w[4] for w in r).strip()
        if line:
            out.append((int(round(y)), line))
    return out


def clean_text(s: str) -> str:
    if not s:
        return ""
    s = s.replace("\u00ad", "").replace("\ufb01", "fi").replace("\ufb02", "fl")
    s = s.replace("\u2018", "'").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = s.replace("\u2013", "-").replace("\u2014", " — ")
    # Fix OCR artifacts of bullet/line noise
    s = re.sub(r"\s+", " ", s).strip()
    for pat, repl in OCR_FIXES:
        s = pat.sub(repl, s)
    s = re.sub(r"\s+°", "°", s)
    s = re.sub(r"\s+([,.;:?!])", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def is_valid_qid(qid: str) -> bool:
    if "-" not in qid:
        return False
    ch, num = qid.split("-", 1)
    if not (ch.isdigit() and num.isdigit()):
        return False
    ch_i, num_i = int(ch), int(num)
    return 1 <= ch_i <= 11 and 1 <= num_i <= 260


def find_page_gutter(words: list[Word], fallback_gx: float) -> float:
    """Find column split x-coordinate on a page using `X-Y. Answer` anchor positions.
    Falls back to a vertical empty-lane search near 750..950 px, then fallback_gx.
    """
    # Filter out running header words
    body = [w for w in words if w[1] > 165 and w[3] < 2130]
    ans_xs: list[int] = []
    # Build rough lines to verify `X-Y. Answer` pairs
    lines = group_words_into_lines(body)
    for idx, wd in enumerate(body):
        t = wd[4]
        if re.match(r"^\d{1,2}-\d{1,3}[\.,]?$", t) and 680 <= wd[0] <= 1020:
            qid_cand = t.rstrip(".,")
            if not is_valid_qid(qid_cand):
                continue
            # Check if "Answer" appears shortly to the right on same line
            ym = 0.5 * (wd[1] + wd[3])
            has_ans = any(
                abs(0.5 * (w2[1] + w2[3]) - ym) <= 12
                and wd[2] <= w2[0] <= wd[2] + 120
                and re.match(r"^Answer$", w2[4], re.I)
                for w2 in body
            )
            if has_ans:
                ans_xs.append(wd[0])

    if ans_xs:
        return float(statistics.median(ans_xs)) - 26.0

    # Fallback: density minimum in [740, 930]
    lo, hi = 740, 930
    bins = [0] * (hi - lo + 1)
    for l, t, r, b, txt, _ in body:
        if r - l > 500:
            continue
        if r >= lo and l <= hi:
            for x in range(max(0, l - lo), min(len(bins), r - lo + 1)):
                bins[x] += 1
    min_v = min(bins) if bins else 0
    if bins and min_v <= 2:
        best_s, best_e, cur_s = -1, -1, None
        for i, v in enumerate(bins):
            if v == min_v:
                if cur_s is None:
                    cur_s = i
            else:
                if cur_s is not None:
                    if i - 1 - cur_s > best_e - best_s:
                        best_s, best_e = cur_s, i - 1
                    cur_s = None
        if cur_s is not None and len(bins) - 1 - cur_s > best_e - best_s:
            best_s, best_e = cur_s, len(bins) - 1
        if best_e - best_s >= 10:
            return lo + 0.5 * (best_s + best_e)

    return fallback_gx


ANS_ANCHOR_RE = re.compile(
    r"^\s*(\d{1,2}-\d{1,3})\s*[\.,:;]?\s*Answer\s+([A-C8])\s*[\.,:;]?\s*(.*)$",
    re.I,
)
Q_ANCHOR_RE = re.compile(
    r"^\s*(\d{1,2}-\d{1,3})(?:\s+([A-Za-z0-9][A-Za-z0-9,\s]{1,28}))?\s*$"
)
FIG_CAPTION_RE = re.compile(r"^\s*(?:FIGURE|FIG\.|LEGEND)\s+\d{1,3}\s*[.—\-–:]", re.I)


def extract_figure_refs(text: str, explanation: str) -> list[int]:
    refs: list[int] = []
    for src in (text, explanation):
        for m in re.finditer(r"Refer to [Ff]igure[s]?\s+([0-9][0-9\s,and\-]{0,24})", src):
            chunk = m.group(1)
            # Stop before page numbers like "on page 2-10"
            chunk = re.split(r"\bon\s+page\b", chunk, flags=re.I)[0]
            chunk = re.sub(r"(\d)\s+(\d)", r"\1\2", chunk)
            for n in re.findall(r"\d+", chunk):
                ni = int(n)
                if 1 <= ni <= 350 and ni not in refs:
                    refs.append(ni)
    # Fallback: standalone "Figure N" inside stem if no "Refer to" matched
    if not refs:
        for m in re.finditer(r"\b[Ff]igure\s+(\d{1,3})\b", text):
            ni = int(m.group(1))
            if 1 <= ni <= 350 and ni not in refs:
                refs.append(ni)
    return refs


def parse_pages(cache_dir: Path) -> tuple[dict[str, dict], dict[str, dict], dict[str, int]]:
    # Pass 1: load words for content pages & calibrate odd/even fallback gutters
    page_words: dict[int, list[Word]] = {}
    odd_gxs: list[float] = []
    even_gxs: list[float] = []

    for pno in range(FIRST_CONTENT_PAGE, LAST_CONTENT_PAGE + 1):
        tsv_path = cache_dir / f"p{pno:03d}.tsv"
        ws = load_page_words(tsv_path)
        page_words[pno] = ws
        # Quick answer anchor estimate for calibration
        body = [w for w in ws if w[1] > 165 and w[3] < 2130]
        for wd in body:
            if re.match(r"^\d{1,2}-\d{1,3}\.$", wd[4]) and 680 <= wd[0] <= 1020:
                if is_valid_qid(wd[4].rstrip(".")):
                    ym = 0.5 * (wd[1] + wd[3])
                    if any(
                        abs(0.5 * (w2[1] + w2[3]) - ym) <= 12
                        and wd[2] <= w2[0] <= wd[2] + 120
                        and re.match(r"^Answer$", w2[4], re.I)
                        for w2 in body
                    ):
                        gx = float(wd[0]) - 26.0
                        if pno % 2 == 1:
                            odd_gxs.append(gx)
                        else:
                            even_gxs.append(gx)

    odd_med = statistics.median(odd_gxs) if odd_gxs else 870.0
    even_med = statistics.median(even_gxs) if even_gxs else 765.0
    print(f"Calibrated median gutters: odd={odd_med:.1f}, even={even_med:.1f}", flush=True)

    # Pass 2: split each page into left (questions) and right (answers) lines
    left_stream: list[tuple[int, int, str]] = []   # (pno, y, line)
    right_stream: list[tuple[int, int, str]] = []  # (pno, y, line)
    qid_page_map: dict[str, int] = {}

    for pno in range(FIRST_CONTENT_PAGE, LAST_CONTENT_PAGE + 1):
        ws = page_words[pno]
        if not ws:
            continue
        # Remove running page header (top < 165 px) and footer (> 2140 px)
        body = [w for w in ws if 165 <= w[1] and w[3] <= 2140]
        if not body:
            continue

        # Detect full-page FIGURE/LEGEND pages: skip figure body above caption when caption is near bottom
        full_lines = group_words_into_lines(body)
        # Find y of any `X-Y. Answer` or `X-Y <subj>` on this page
        q_ys = [
            y for y, ln in full_lines
            if re.search(r"\b\d{1,2}-\d{1,3}\s*[\.,:;]?\s*Answer\s+[A-C8]\b", ln, re.I)
            or re.match(r"^\d{1,2}-\d{1,3}\s+[A-Za-z0-9]{2,5}\b", ln)
        ]
        # Skip pages with no Q/A anchors at all unless previous page had an ongoing Q/A
        # (We still check carefully so multi-page continuations aren't dropped)
        fig_cap_ys = [y for y, ln in full_lines if FIG_CAPTION_RE.match(ln)]

        fb = odd_med if pno % 2 == 1 else even_med
        gx = find_page_gutter(body, fallback_gx=fb)

        # If a figure caption sits near top/middle and all Q/A anchors are BELOW it,
        # trim everything above the lowest figure caption above the first Q/A anchor!
        cutoff_y = 165
        if q_ys and fig_cap_ys:
            first_qa = min(q_ys)
            caps_above = [cy for cy in fig_cap_ys if cy < first_qa - 10]
            if caps_above:
                cutoff_y = max(caps_above) + 18

        filtered_body = [w for w in body if w[1] >= cutoff_y]
        p_left = [w for w in filtered_body if 0.5 * (w[0] + w[2]) < gx]
        p_right = [w for w in filtered_body if 0.5 * (w[0] + w[2]) >= gx]

        ll = group_words_into_lines(p_left)
        rl = group_words_into_lines(p_right)

        # Also handle pages with NO question/answer anchors AND a big figure caption (pure figure page)
        if not q_ys and fig_cap_ys:
            continue

        # Record QID page map from right side (and full lines)
        for _, ln in full_lines:
            am = re.search(r"\b(\d{1,2}-\d{1,3})\s*[\.,:;]?\s*Answer\s+[A-C8]\b", ln, re.I)
            if am and is_valid_qid(am.group(1)):
                qid_page_map.setdefault(am.group(1), pno)

        # If a page has ONLY a figure caption or section header and zero Q/A anchors AND zero option lines, skip
        if not q_ys and not any(re.match(r"^[A-C]\s*[—\-–.]\s*", ln) for _, ln in ll):
            continue

        for y, ln in ll:
            ls = ln.strip()
            if CHAPTER_HEADER_RE.match(ls) or FIG_CAPTION_RE.match(ls):
                continue
            left_stream.append((pno, y, ls))

        for y, ln in rl:
            ls = ln.strip()
            if CHAPTER_HEADER_RE.match(ls) or FIG_CAPTION_RE.match(ls):
                continue
            right_stream.append((pno, y, ls))

    print(f"Left lines: {len(left_stream):,} | Right lines: {len(right_stream):,}", flush=True)

    # Parse Answers from right_stream (with fallback check on left_stream if any slipped)
    answers = _parse_answers_stream(right_stream)
    # Catch rare answer keys that landed on left side
    for qid, ans_obj in _parse_answers_stream(left_stream).items():
        if qid not in answers:
            answers[qid] = ans_obj

    valid_qids = set(answers.keys())

    # Parse Questions from left_stream
    questions = _parse_questions_stream(left_stream, valid_qids)

    # Retry unmatched QIDs from page-level raw lines (handles rare shifted/full-width pages)
    unmatched = sorted(valid_qids - set(questions.keys()), key=lambda s: [int(x) for x in s.split("-")])
    if unmatched:
        extra = _parse_questions_stream(right_stream, set(unmatched))
        for qid, qobj in extra.items():
            if qid not in questions:
                questions[qid] = qobj

    return questions, answers, qid_page_map


def _parse_answers_stream(stream: list[tuple[int, int, str]]) -> dict[str, dict]:
    anchors: list[tuple[int, str, str, str]] = []  # (idx, qid, ans, rest)
    for i, (pno, y, ln) in enumerate(stream):
        m = ANS_ANCHOR_RE.match(ln)
        if not m:
            continue
        qid = m.group(1)
        if not is_valid_qid(qid):
            continue
        ans = m.group(2).upper()
        if ans == "8":
            ans = "B"
        anchors.append((i, qid, ans, m.group(3).strip()))

    answers: dict[str, dict] = {}
    for idx, (start_i, qid, ans, rest) in enumerate(anchors):
        end_i = anchors[idx + 1][0] if idx + 1 < len(anchors) else len(stream)
        pno_start = stream[start_i][0]
        parts = [rest] if rest else []
        for j in range(start_i + 1, end_i):
            pno_j, _, ln = stream[j]
            # Do not bleed across more than 1 page break for a single explanation
            if pno_j > pno_start + 1:
                break
            ls = ln.strip()
            if not ls:
                continue
            # Stop if a new question or figure caption begins in the stream
            if FIG_CAPTION_RE.match(ls):
                break
            if re.match(r"^\d{1,2}-\d{1,3}\s+[A-Z]\d{2,3}\b", ls):
                break
            if CHAPTER_HEADER_RE.match(ls):
                continue
            # Stop on obvious standalone figure/table header or section header
            if re.match(r"^SECTION\s+[A-Z]\b", ls, re.I):
                break
            parts.append(ls)

        exp = clean_text(" ".join(parts))
        # Guard against trailing letter-suffixed sub-question bleed (e.g., `3-67A. Answer C.`, `8-51A. Answer B.`)
        exp = re.split(r"\s+\d{1,2}-\d{1,3}[A-Z]?\.\s*An[se]wer\s+[A-C]\b", exp, flags=re.I)[0].strip()
        # Strip trailing section-intro bleed across page breaks on two known pages
        if qid == "4-6":
            exp = re.split(r"\s+under IFR and Part 91\b", exp)[0].strip()
        elif qid == "7-79":
            exp = re.split(r"\s+categories\s+—\s+those that use\b", exp)[0].strip()
        # Strip trailing section/book-page artifacts
        exp = re.sub(r"\s+\d{1,2}-\d{1,3}$", "", exp).strip()
        if qid not in answers or len(exp) > len(answers[qid]["explanation"]):
            answers[qid] = {"correct": ans, "explanation": exp, "page": pno_start}

    return answers


OPTION_LINE_RE = re.compile(r"^([A-C])\s*[—\-–~•·\.]\s*(.*)$")


def _parse_questions_stream(
    stream: list[tuple[int, int, str]], valid_qids: set[str]
) -> dict[str, dict]:
    anchors: list[tuple[int, int, str, str]] = []  # (idx, pno, qid, subj_code)
    for i, (pno, y, ln) in enumerate(stream):
        # Skip answer lines if any leaked
        if ANS_ANCHOR_RE.match(ln):
            continue
        m = Q_ANCHOR_RE.match(ln)
        if not m:
            continue
        qid = m.group(1)
        subj = (m.group(2) or "").strip()
        if not is_valid_qid(qid):
            continue
        if qid not in valid_qids:
            continue
        # Avoid matching a bare page number if a subject code isn't present AND next line isn't text
        anchors.append((i, pno, qid, subj))

    questions: dict[str, dict] = {}
    for idx, (start_i, pno_start, qid, subj) in enumerate(anchors):
        end_i = anchors[idx + 1][0] if idx + 1 < len(anchors) else len(stream)
        body_lines: list[str] = []
        for j in range(start_i + 1, end_i):
            pno_j, _, ln = stream[j]
            if pno_j > pno_start + 1:
                break
            ls = ln.strip()
            if not ls:
                continue
            if ANS_ANCHOR_RE.match(ls):
                continue
            if CHAPTER_HEADER_RE.match(ls) or FIG_CAPTION_RE.match(ls):
                continue
            if re.match(r"^SECTION\s+[A-Z]\b", ls, re.I):
                break
            # Skip standalone subject code if OCR put it on line after QID
            if not body_lines and not subj and SUBJ_CODE_RE.match(ls):
                subj = ls
                continue
            body_lines.append(ls)

        if not body_lines:
            continue

        # Normalize OCR quirks on option starts (e.g., `A— 147`, `B- foo`, `¢ C - bar`)
        norm_lines: list[str] = []
        for bl in body_lines:
            # Handle inline `... c — 4.`, `... Cc — 4.`, `... CcC — 4.`, `... b — foo`
            bl2 = re.sub(
                r"\s+(?:[Cc][cC]{0,2}|[Bb])\s*[—\-–]\s+",
                lambda m: f"\n{'B' if m.group(0).strip()[0].lower() == 'b' else 'C'} - ",
                bl,
            )
            bl2 = re.sub(r"^(?:CcC|Cc|[cC])\s*[—\-–]\s*", "C - ", bl2)
            bl2 = re.sub(r"^[^\wA-C]{1,2}\s*([A-Ca-c])\s*[—\-–]\s*", lambda m: f"{m.group(1).upper()} - ", bl2)
            bl2 = re.sub(r"^([A-Ca-c])\s*[—\-–]\s*", lambda m: f"{m.group(1).upper()} - ", bl2)
            norm_lines.extend(bl2.split("\n"))

        # Split stem vs options A/B/C
        stem_lines: list[str] = []
        options: dict[str, list[str]] = {}
        cur_opt: str | None = None
        seen_opts: list[str] = []

        for nl in norm_lines:
            ns = nl.strip()
            if not ns:
                continue
            om = OPTION_LINE_RE.match(ns)
            if om:
                letter = om.group(1).upper()
                val = om.group(2).strip()
                # Guard against false positive option marker inside stem (e.g. "A. 1. ..." before B/C)
                if cur_opt is None and letter != "A":
                    stem_lines.append(ns)
                    continue
                if letter == "A" and "A" in seen_opts:
                    # Unexpected duplicate A — stop (likely next question bleed)
                    break
                cur_opt = letter
                seen_opts.append(letter)
                options.setdefault(letter, [])
                if val:
                    options[letter].append(val)
            else:
                if cur_opt is None:
                    stem_lines.append(ns)
                else:
                    # Stop if a section/chapter/new question heading leaks after option C
                    if cur_opt == "C" and (
                        re.match(r"^(?:[A-Z\s]{12,})$", ns)
                        or re.match(r"^\d{1,2}\.\s+[A-Z]", ns)
                    ):
                        break
                    options[cur_opt].append(ns)

        q_text = clean_text(" ".join(stem_lines))
        # Strip any accidental leading answer prefix
        q_text = re.sub(r"^\d{1,2}-\d{1,3}\.\s*Answer\s+[A-C]\.?\s*", "", q_text, flags=re.I).strip()

        clean_opts: dict[str, str] = {}
        for k in ("A", "B", "C"):
            if k in options:
                v = clean_text(" ".join(options[k]))
                v = re.sub(r"\s+\d{1,2}-\d{1,3}$", "", v).strip()
                if v:
                    clean_opts[k] = v

        if len(q_text) < 10 or len(clean_opts) < 2:
            continue

        cand = {
            "id": qid,
            "plt": normalize_subj_code(subj),
            "text": q_text,
            "options": clean_opts,
            "page": pno_start,
        }
        prev = questions.get(qid)
        if (
            prev is None
            or len(clean_opts) > len(prev["options"])
            or (len(clean_opts) == len(prev["options"]) and len(q_text) > len(prev["text"]))
        ):
            questions[qid] = cand

    return questions


# Visually verified overrides for edge-case scanned pages (clipped left margins,
# faint scan tears, or OCR-dropped option letters). Answer key letters & explanations
# are still pulled verbatim from the parsed Answer Key stream!
VERIFIED_OVERRIDES: dict[str, dict] = {
    "2-16": {
        "plt": "H931",
        "text": "(Refer to figure 44 on page 2-10.) What CAS must be used to maintain the filed TAS at the flight planned altitude if the outside air temperature is +5°C?",
        "options": {"A": "147 KCAS.", "B": "150 KCAS.", "C": "154 KCAS."},
    },
    "2-167": {
        "plt": "J01",
        "text": "(Refer to figure 81 on page 2-66.) When checking a dual VOR system by use of a VOT, which illustration indicates the VOR's are satisfactory?",
        "options": {"A": "1.", "B": "2.", "C": "4."},
    },
    "2-172": {
        "plt": "J01",
        "text": "Which indications are acceptable tolerances when checking both VOR receivers by use of the VOT?",
        "options": {
            "A": "360° TO and 003° TO, respectively.",
            "B": "001° FROM and 005° FROM, respectively.",
            "C": "176° TO and 003° FROM, respectively.",
        },
    },
    "2-199": {
        "plt": "H831",
        "text": "(Refer to figure 95.) What is the lateral displacement in degrees from the desired radial on the No. 2 NAV?",
        "options": {"A": "1°.", "B": "2°.", "C": "4°."},
    },
    "2-223": {
        "plt": "H830",
        "text": "(Refer to figure 105.) If the magnetic heading shown for airplane 3 is maintained, which ADF illustration would indicate the airplane is on the 120° magnetic bearing TO the station?",
        "options": {"A": "4.", "B": "5.", "C": "8."},
    },
    "3-26": {
        "plt": "B09",
        "text": "(Refer to figure 92 on page 3-11.) What is the minimum in-flight visibility and distance from clouds required in VFR conditions above clouds at 13,500 feet MSL (above 1200 feet AGL) in Class G airspace during daylight hours for area 2?",
        "options": {
            "A": "5 miles, (A) 1,000 feet; (C) 2,000 feet; (D) 500 feet.",
            "B": "3 miles; (A) 1,000 feet; (C) 1 mile; (D) 1,000 feet.",
            "C": "5 miles; (A) 1,000 feet; (C) 1 mile; (D) 1,000 feet.",
        },
    },
    "3-113": {
        "plt": "J14",
        "text": "When operating under IFR with a VFR-On-Top clearance, what altitude should be maintained?",
        "options": {
            "A": "An IFR cruising altitude appropriate to the magnetic course being flown.",
            "B": "A VFR cruising altitude appropriate to the magnetic course being flown and as restricted by ATC.",
            "C": "The last IFR altitude assigned by ATC.",
        },
    },
    "5-29": {
        "plt": "B11",
        "text": "(Refer to figure 89 on page 5-9.) What are the oxygen requirements for an IFR flight northeast bound from Bryce Canyon on V382 at the lowest appropriate altitude in an unpressurized aircraft?",
        "options": {
            "A": "The required minimum crew must be provided and use supplemental oxygen for that part of the flight of more than 30 minutes.",
            "B": "The required minimum crew must be provided and use supplemental oxygen for that part of the flight of more than 30 minutes, and the passengers must be provided supplemental oxygen.",
            "C": "The required minimum crew must be provided and use supplemental oxygen, and all occupants must be provided supplemental oxygen for the entire flight above 15,000 feet.",
        },
    },
    "5-52": {
        "plt": "J17",
        "text": "Which report should be made to ATC without a specific request when not in radar contact?",
        "options": {
            "A": "Entering instrument meteorological conditions.",
            "B": "When leaving final approach fix inbound on final approach.",
            "C": "Correcting an E.T.A. any time a previous E.T.A. is in error in excess of 2 minutes.",
        },
    },
    "7-5": {
        "plt": "J42",
        "text": "(Refer to figure 42A on page 7-6.) Which navigational information and services would be available to the pilot when using the localizer frequency?",
        "options": {
            "A": "Localizer and glide slope, DME, TACAN with no voice capability.",
            "B": "Localizer information only, ATIS and DME are available.",
            "C": "Localizer and glide slope, DME, and no voice capability.",
        },
    },
    "7-6": {
        "plt": "J42",
        "text": "(Refer to figures 42 and 42A on page 7-5 and 7-6.) What is the difference in elevation (in feet MSL) between the airport elevation and the TDZE for RWY 36L?",
        "options": {"A": "15 feet.", "B": "18 feet.", "C": "22 feet."},
    },
    "7-7": {
        "plt": "J42",
        "text": "(Refer to figure 42A on page 7-6.) What rate of descent should you plan to use initially to establish the glidepath for the ILS RWY 36L approach? (Use 120 knots groundspeed.)",
        "options": {"A": "425 feet per minute.", "B": "530 feet per minute.", "C": "635 feet per minute."},
    },
    "7-8": {
        "plt": "J42",
        "text": "(Refer to figure 55 on page 6-7.) Under which condition should a missed approach procedure be initiated if the runway environment (Paso Robles Municipal Airport) is not in sight?",
        "options": {
            "A": "After descending to 1,440 feet MSL.",
            "B": "After descent to 1,440 feet or reaching the 1 NM DME, whichever occurs first.",
            "C": "When you reach the established missed approach point and determine the visibility is less than 1 mile.",
        },
    },
    "7-70": {
        "plt": "J18",
        "text": "When cleared to execute a published sidestep maneuver for a specific approach and landing on the parallel runway, at what point is the pilot expected to commence this maneuver?",
        "options": {
            "A": "At the published minimum altitude for a circling approach.",
            "B": "As soon as possible after the runway or runway environment is in sight.",
            "C": "At the localizer MDA minimum and when the runway is in sight.",
        },
    },
    "7-76": {
        "plt": "J31",
        "text": "What visual illusion creates the same effect as a narrower-than-usual runway?",
        "options": {
            "A": "An upsloping runway.",
            "B": "A wider-than-usual runway.",
            "C": "A downsloping runway.",
        },
    },
    "9-4": {
        "plt": "I27",
        "text": "Steady precipitation, in contrast to showers, preceding a front is an indication of",
        "options": {
            "A": "stratiform clouds with moderate turbulence.",
            "B": "cumuliform clouds with little or no turbulence.",
            "C": "stratiform clouds with little or no turbulence.",
        },
    },
    "9-42": {
        "plt": "I21",
        "text": "Which weather conditions should be expected beneath a low-level temperature inversion layer when the relative humidity is high?",
        "options": {
            "A": "Smooth air and poor visibility due to fog, haze, or low clouds.",
            "B": "Light wind shear and poor visibility due to haze and light rain.",
            "C": "Turbulent air and poor visibility due to fog, low stratus-type clouds, and showery precipitation.",
        },
    },
    "9-50": {
        "plt": "I29",
        "text": "Which family of clouds is least likely to contribute to structural icing on an aircraft?",
        "options": {
            "A": "Low clouds.",
            "B": "High clouds.",
            "C": "Clouds with extensive vertical development.",
        },
    },
}


def run_extraction(
    pdf_path: Path,
    cache_dir: Path,
    out_path: Path,
    manifest_path: Path,
    audit: bool,
) -> dict:
    ensure_ocr_cache(pdf_path, cache_dir)
    questions, answers, qid_page_map = parse_pages(cache_dir)

    # Apply visually verified overrides for edge-case scanned pages
    for qid, ov in VERIFIED_OVERRIDES.items():
        if qid in answers:
            questions[qid] = {
                "id": qid,
                "plt": ov["plt"],
                "text": ov["text"],
                "options": dict(ov["options"]),
                "page": answers[qid].get("page"),
            }

    print(f"Total answer keys parsed: {len(answers)}", flush=True)
    print(f"Total questions parsed:   {len(questions)}", flush=True)

    # Sort all QIDs numerically by chapter then question number
    all_qids = sorted(
        set(answers.keys()) & set(questions.keys()),
        key=lambda s: [int(x) for x in s.split("-")],
    )
    unmatched = sorted(
        set(answers.keys()) - set(questions.keys()),
        key=lambda s: [int(x) for x in s.split("-")],
    )

    final: list[dict] = []
    for qid in all_qids:
        q = questions[qid]
        ans = answers[qid]
        ch = qid.split("-")[0]
        # Clean rare trailing FIGURE caption / next-QID / Reserved / diagram table bleed from options
        clean_options: dict[str, str] = {}
        for k, v in q["options"].items():
            v2 = re.sub(r"\s+FIGURE\b.*$", "", v, flags=re.I).strip()
            v2 = re.sub(r"\s+§-\d+.*$", "", v2).strip()
            v2 = re.sub(r"\s+\d{1,2}-\d{1,3}[A-Z0-9]?\.?\s+(?:Reserved|[A-Za-z0-9]{1,5}\.?\s+(?:Which|What|When|Where|How|If|An|\(Refer|Precision)).*$", "", v2, flags=re.I).strip()
            v2 = re.sub(r"\bAsa\b", "As a", v2)
            v2 = re.sub(r"\s+\d{1,2}\.\d{1,3}\s+\d{1,3}\s+.*$", "", v2).strip()
            v2 = re.sub(r"\s+NAV\s*-\s*1\s+FREQ\b.*$", "", v2, flags=re.I).strip()
            v2 = re.sub(r"\s+NO\.\s*1\s+FREQ\b.*$", "", v2, flags=re.I).strip()
            v2 = re.sub(r"\s+—\s+—\s+—\s*=.*$", "", v2).strip()
            v2 = re.sub(r"\s+\d{1,2}-\d{1,3}[A-Z]?\s+[A-Z]\d{2,3}\b.*$", "", v2).strip()
            # Fix `|`-for-`1` OCR artifacts inside options (e.g., `| hour`, `| minute`, `| mile`, `| 1/2`)
            v2 = re.sub(r"(^|\s)\|\s+(?=(?:hour|minute|mile|and\s+1/4|1/2))", r"\g<1>1 ", v2, flags=re.I)
            v2 = v2.replace("airs| e", "airspeed.")
            # Clean trailing double-period `..` and `7C.` -> `7°C.`
            v2 = re.sub(r"\.\.$", ".", v2)
            if qid == "9-98" and k == "C" and v2 == "7C.":
                v2 = "7°C."
            clean_options[k] = v2
        fig_refs = extract_figure_refs(q["text"], ans["explanation"])
        rec: dict = {
            "id": qid,
            "plt": q["plt"],
            "category": IR_CATEGORIES[ch],
            "text": q["text"],
            "options": clean_options,
            "correct": ans["correct"],
            "explanation": ans["explanation"],
        }
        if fig_refs:
            rec["figureRef"] = fig_refs[0]
            if len(fig_refs) > 1:
                rec["figureRefs"] = fig_refs
        final.append(rec)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(final, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {len(final)} questions -> {out_path}", flush=True)

    # Audit stats
    ch_counts = Counter(q["id"].split("-")[0] for q in final)
    ans_dist = Counter(q["correct"] for q in final)
    leaks = [q["id"] for q in final if re.search(r"Answer\s+[A-C]\.", q["text"], re.I)]
    under_3 = [q["id"] for q in final if len(q["options"]) < 3]
    short_exp = [q["id"] for q in final if len(q["explanation"]) < 15]
    empty_plt = [q["id"] for q in final if not q["plt"]]
    unique_figs = sorted(
        {
            f
            for q in final
            for f in ([q["figureRef"]] if "figureRef" in q else []) + q.get("figureRefs", [])
        }
    )

    missing_figs: list[int] = []
    if manifest_path.exists():
        m = json.loads(manifest_path.read_text(encoding="utf-8"))
        avail = {int(k) for k in m.get("figures", {}).keys() if k.isdigit()}
        missing_figs = [f for f in unique_figs if f not in avail]

    report = {
        "pdf": str(pdf_path),
        "total_answer_keys": len(answers),
        "total_extracted": len(final),
        "unmatched_count": len(unmatched),
        "unmatched_qids": {u: answers[u].get("page") or qid_page_map.get(u) for u in unmatched},
        "chapters": [
            {"chapter": ch, "title": IR_CATEGORIES[ch], "count": ch_counts.get(ch, 0)}
            for ch in sorted(IR_CATEGORIES.keys(), key=int)
        ],
        "answer_distribution": {k: ans_dist.get(k, 0) for k in ("A", "B", "C")},
        "answer_leaks_in_stem": leaks,
        "under_3_options_count": len(under_3),
        "under_3_options": {u: questions[u].get("page") for u in under_3},
        "short_explanations_count": len(short_exp),
        "short_explanations": short_exp,
        "empty_plt_count": len(empty_plt),
        "with_figureRef": sum(1 for q in final if "figureRef" in q),
        "unique_figures_count": len(unique_figs),
        "unique_figures": unique_figs,
        "missing_from_manifest_count": len(missing_figs),
        "missing_from_manifest": missing_figs,
    }
    if audit:
        print("\n=== IR EXTRACTION AUDIT ===", flush=True)
        print(json.dumps(report, indent=2), flush=True)
    return report


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", type=Path, default=DEFAULT_PDF)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--audit", action="store_true")
    args = parser.parse_args()
    run_extraction(args.pdf, args.cache_dir, args.out, args.manifest, args.audit)


if __name__ == "__main__":
    main()
