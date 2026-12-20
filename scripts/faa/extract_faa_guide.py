#!/usr/bin/env python3
"""
Word-level gutter-clipping extractor for FAA/Jeppesen Airman Knowledge Test Guide PDFs.

Handles alternating odd/even column margins, rotated vertical side-tab labels,
OCR-merged cross-column spans, spaced figure references (`Figure 1 0` -> `10`),
and common scan OCR artifacts.

Usage:
  python scripts/faa/extract_faa_guide.py --mode cpl ^
      --pdf "C:\\Users\\Mi5a\\Desktop\\gggg\\Commercial Airmen Knowledge Test Guide 2021 -by MaxAI.pdf" ^
      --out "public/question-bank/faa/cpl_questions.json" --audit

  python scripts/faa/extract_faa_guide.py --mode ir ^
      --pdf "<path to Instrument Airmen Knowledge Test Guide.pdf>" ^
      --out "public/question-bank/faa/ir_questions.json" --audit
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
from collections import Counter
from pathlib import Path

import fitz

fitz.TOOLS.mupdf_display_errors(False)
sys.stdout.reconfigure(encoding="utf-8")

CPL_CATEGORIES: dict[str, str] = {
    "1": "Building Professional Experience",
    "2": "Principles of Instrument Flight",
    "3": "The Flight Environment",
    "9": "Meteorology",
    "11": "Advanced Systems",
    "12": "Aerodynamics & Performance Limitations",
    "13": "Commercial Flight Considerations",
    "14": "Commercial Maneuvers",
}

IR_CATEGORIES: dict[str, str] = {
    "1": "Building Professional Experience",
    "2": "Principles of Instrument Flight",
    "3": "The Flight Environment",
    "4": "Instrument Charts & Procedures",
    "5": "Departures & En Route",
    "6": "Arrivals & Approaches",
    "7": "Holding Procedures",
    "8": "IFR Flight Considerations",
    "9": "Meteorology",
    "10": "IFR Cross-Country",
}

OCR_WORD_FIXES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bAirp1ane\b"), "Airplane"),
    (re.compile(r"\bairp1ane\b"), "airplane"),
    (re.compile(r"\btl1e\b"), "the"),
    (re.compile(r"\bth\.e\b"), "the"),
    (re.compile(r"\bpi1ot\b"), "pilot"),
    (re.compile(r"\bPi1ot\b"), "Pilot"),
    (re.compile(r"\ba1titude\b"), "altitude"),
    (re.compile(r"\bweatl1er\b"), "weather"),
    (re.compile(r"\bv;eather\b"), "weather"),
    (re.compile(r"\bMa~imun1\b"), "Maximum"),
    (re.compile(r"\bma~imun1\b"), "maximum"),
    (re.compile(r"\bAHAS\b"), "AHRS"),
    (re.compile(r"\bf1ight\b"), "flight"),
    (re.compile(r"\bf1aps\b"), "flaps"),
    (re.compile(r"\bcontro1\b"), "control"),
    (re.compile(r"\bcontr\s+o1\b"), "control"),
    (re.compile(r"\bvve\b"), "we"),
    (re.compile(r"\bvvith\b"), "with"),
    (re.compile(r"\bwi11\b"), "will"),
    (re.compile(r"\bwhic11\b"), "which"),
    (re.compile(r"\bwl1ich\b"), "which"),
    (re.compile(r"\bsho11ld\b"), "should"),
    (re.compile(r"\bcou1d\b"), "could"),
    (re.compile(r"\bwou1d\b"), "would"),
    (re.compile(r"\bshou1d\b"), "should"),
    (re.compile(r"\bca11\b"), "call"),
    (re.compile(r"\ba1so\b"), "also"),
    (re.compile(r"\bon1y\b"), "only"),
    (re.compile(r"\b1and\b"), "land"),
    (re.compile(r"\b1anding\b"), "landing"),
    (re.compile(r"\b1ow\b"), "low"),
    (re.compile(r"\b1eft\b"), "left"),
    (re.compile(r"\b1evel\b"), "level"),
    (re.compile(r"\b1oad\b"), "load"),
    (re.compile(r"\b1imit\b"), "limit"),
    (re.compile(r"\b1imits\b"), "limits"),
    (re.compile(r"\b1ine\b"), "line"),
    (re.compile(r"\b1ines\b"), "lines"),
    (re.compile(r"\b1ess\b"), "less"),
    (re.compile(r"\b1ight\b"), "light"),
    (re.compile(r"\b1ights\b"), "lights"),
    (re.compile(r"\b1ong\b"), "long"),
    (re.compile(r"\b1oss\b"), "loss"),
    (re.compile(r"\b1ocal\b"), "local"),
    (re.compile(r"\b1eg\b"), "leg"),
    (re.compile(r"\b1egs\b"), "legs"),
    (re.compile(r"\b1ead\b"), "lead"),
    (re.compile(r"\b1earn\b"), "learn"),
    (re.compile(r"\b1arge\b"), "large"),
    (re.compile(r"\b1ast\b"), "last"),
    (re.compile(r"\b1ayer\b"), "layer"),
    (re.compile(r"\b1ayers\b"), "layers"),
    (re.compile(r"\b1ift\b"), "lift"),
    (re.compile(r"\b1og\b"), "log"),
    (re.compile(r"\b1ogged\b"), "logged"),
    (re.compile(r"\b1ogbook\b"), "logbook"),
    (re.compile(r"\b1ocated\b"), "located"),
    (re.compile(r"\b1ocation\b"), "location"),
    (re.compile(r"\b1ower\b"), "lower"),
    (re.compile(r"\b1ongitudinal\b"), "longitudinal"),
    (re.compile(r"\b1ateral\b"), "lateral"),
    (re.compile(r"\b1eftward\b"), "leftward"),
    (re.compile(r"\bdeg\s*\.?\s*rees\b", re.I), "degrees"),
    (re.compile(r"\bft\s+/\s+min\b", re.I), "ft/min"),
    (re.compile(r"\b(\d)\s+0\s*°"), r"\g<1>0°"),
    (re.compile(r"Figure\s+(\d)\s+(\d)(?!\d)", re.I), r"Figure \1\2"),
    (re.compile(r"Figure\s+(\d)\s+(\d)\s+(\d)(?!\d)", re.I), r"Figure \1\2\3"),
    (re.compile(r"([Ff]igure)\s+1l\b"), r"\1 11"),
    (re.compile(r"([Ff]igure)\s+l(\d)\b"), r"\1 1\2"),
    (re.compile(r"\b(\d+)\s+\.\s*(\d+)\b"), r"\1.\2"),
]

NOISE_LINE_PATTERNS = [
    re.compile(r"^FAA Airman Knowledge", re.I),
    re.compile(r"^CHAPTER\s+\d+\s*$", re.I),
    re.compile(r"^SECTION\s+[A-Z]\b.*$", re.I),
    re.compile(r"^Section\s+[A-Z]\s*[-—–]\s*.+$"),
    re.compile(r"^(Building Professional Experience|Principles of Instrument Flight|"
               r"The Flight Environment|Meteorology|Advanced Systems|"
               r"Aerodynamics and Performance Limitations|Aerodynamics and Perlormance Limitations|"
               r"Commercial Flight Considerations|Commercial Maneuvers|"
               r"Instrument Charts and Procedures)\s*(?:CHAPTER\s+\d+)?\s*$", re.I),
    re.compile(r"^MuPDF error", re.I),
    re.compile(r"^\d{1,2}-\d{1,3}\s*$"),  # standalone page numbers checked carefully below
]


def _extract_horizontal_words(page: fitz.Page, is_odd: bool = True) -> list[tuple[float, float, float, float, str]]:
    """Return horizontal word boxes (x0, y0, x1, y1, text), excluding vertical margin tabs & watermarks."""
    h = page.rect.height
    w = page.rect.width
    # Strip scanned rotated margin sidebar text (odd: x=28..52, even: x=575..605)
    left_cut = 62 if is_odd else 40
    right_cut = w - 25 if is_odd else w - 45
    d = page.get_text("dict")
    horiz_lines: list[tuple[float, float, float, float]] = []
    for blk in d.get("blocks", []):
        if blk.get("type") != 0:
            continue
        for ln in blk.get("lines", []):
            dx, dy = ln.get("dir", (1.0, 0.0))
            if abs(dy) > 0.45:
                continue
            x0, y0, x1, y1 = ln["bbox"]
            if y0 < 36 or y1 > h - 30:
                continue
            if x1 < left_cut or x0 > right_cut:
                continue
            horiz_lines.append((x0, y0, x1, y1))

    words_out: list[tuple[float, float, float, float, str]] = []
    for wx0, wy0, wx1, wy1, txt, *_ in page.get_text("words"):
        txt = txt.strip()
        if not txt:
            continue
        if wy0 < 36 or wy1 > h - 30:
            continue
        if wx1 < left_cut or wx0 > right_cut:
            continue
        # Reject tall narrow rotated OCR tokens
        bw, bh = max(0.1, wx1 - wx0), max(0.1, wy1 - wy0)
        if bh > 28 and bh > bw * 1.4:
            continue
        # Ensure word belongs to a horizontal line (not rotated side tab)
        ym = 0.5 * (wy0 + wy1)
        xm = 0.5 * (wx0 + wx1)
        in_horiz = False
        for lx0, ly0, lx1, ly1 in horiz_lines:
            if ly0 - 4 <= ym <= ly1 + 4 and lx0 - 6 <= xm <= lx1 + 6:
                in_horiz = True
                break
        if in_horiz:
            words_out.append((wx0, wy0, wx1, wy1, txt))
    return words_out


def _find_gutter(
    words: list[tuple[float, float, float, float, str]],
    fallback: float,
    lo: int = 278,
    hi: int = 302,
) -> tuple[float, int, int]:
    """Find best vertical column split within parity-specific bounds [lo, hi]."""
    bins = [0] * (hi - lo + 1)
    # Count word intervals (ignore giant merged words > 240px wide)
    for x0, y0, x1, y1, txt in words:
        if x1 - x0 > 240:
            continue
        if re.match(r"^(CHAPTER|Section|FAA|TABLE|APPENDIX)", txt):
            continue
        a = max(0, int(x0) - lo)
        b = min(len(bins) - 1, int(x1) - lo)
        if x1 >= lo and x0 <= hi:
            for i in range(a, b + 1):
                bins[i] += 1

    min_v = min(bins)
    best_len, best_s, best_e = 0, -1, -1
    cur_s = None
    for i, val in enumerate(bins):
        if val <= min_v:
            if cur_s is None:
                cur_s = i
        else:
            if cur_s is not None:
                if i - cur_s > best_len:
                    best_len, best_s, best_e = i - cur_s, cur_s, i - 1
                cur_s = None
    if cur_s is not None and len(bins) - cur_s > best_len:
        best_len, best_s, best_e = len(bins) - cur_s, cur_s, len(bins) - 1

    if best_len >= 4 and min_v <= 2:
        return lo + 0.5 * (best_s + best_e), best_len, min_v
    return fallback, best_len, min_v


def _words_to_lines(words: list[tuple[float, float, float, float, str]]) -> list[str]:
    """Group column words into top-to-bottom visual lines."""
    if not words:
        return []
    words_sorted = sorted(words, key=lambda w: (0.5 * (w[1] + w[3]), w[0]))
    rows: list[list[tuple[float, float, float, float, str]]] = []
    row_ys: list[float] = []
    for wd in words_sorted:
        ym = 0.5 * (wd[1] + wd[3])
        if rows and abs(ym - row_ys[-1]) <= 4.5:
            rows[-1].append(wd)
            row_ys[-1] = sum(0.5 * (x[1] + x[3]) for x in rows[-1]) / len(rows[-1])
        else:
            rows.append([wd])
            row_ys.append(ym)
    lines: list[str] = []
    for r in rows:
        r.sort(key=lambda w: w[0])
        line = " ".join(w[4] for w in r).strip()
        if line:
            lines.append(line)
    return lines


def _collect_columns_word_level(pdf_path: Path) -> tuple[list[str], list[str], dict[str, int]]:
    doc = fitz.open(str(pdf_path))
    print(f"PDF: {doc.page_count} pages ({pdf_path.name})", flush=True)

    # Pass 1: gather words + estimate odd/even median gutters
    page_words: list[list[tuple[float, float, float, float, str]]] = []
    odd_gutters: list[float] = []
    even_gutters: list[float] = []

    for pno in range(doc.page_count):
        is_odd = (pno + 1) % 2 == 1
        ws = _extract_horizontal_words(doc[pno], is_odd=is_odd)
        page_words.append(ws)
        if pno < 10 or len(ws) < 30:
            continue
        lo, hi, fb = (278, 302, 290.0) if is_odd else (304, 332, 316.0)
        gx, width, occ = _find_gutter(ws, fallback=fb, lo=lo, hi=hi)
        if width >= 6 and occ == 0:
            if is_odd:
                odd_gutters.append(gx)
            else:
                even_gutters.append(gx)

    odd_med = statistics.median(odd_gutters) if odd_gutters else 290.0
    even_med = statistics.median(even_gutters) if even_gutters else 316.0
    print(f"  Calibrated median gutters: odd={odd_med:.1f}, even={even_med:.1f}", flush=True)

    left_lines: list[str] = []
    right_lines: list[str] = []
    qid_page_map: dict[str, int] = {}

    # Pass 2: split words cleanly per page using adaptive gutter
    for pno, ws in enumerate(page_words):
        if len(ws) < 10:
            continue
        # Skip TOC / preface pages before Chapter 1 questions start (check for real QID/Answer later)
        if pno < 12:
            continue
        is_odd = (pno + 1) % 2 == 1
        lo, hi = (278, 302) if is_odd else (304, 332)
        fallback = odd_med if is_odd else even_med
        gx, width, occ = _find_gutter(ws, fallback=fallback, lo=lo, hi=hi)

        p_left = []
        p_right = []
        for wd in ws:
            xc = 0.5 * (wd[0] + wd[2])
            if xc < gx:
                p_left.append(wd)
            else:
                p_right.append(wd)

        ll = _words_to_lines(p_left)
        rl = _words_to_lines(p_right)

        # Drop page header/footer chapter label if top line matches running header
        def _strip_running_headers(lines: list[str]) -> list[str]:
            out = []
            for idx, ln in enumerate(lines):
                if idx < 2 and re.match(
                    r"^(CHAPTER\s+\d+|Building Professional Experience|Principles of Instrument Flight|"
                    r"The Flight Environment|Meteorology|Advanced Systems|Aerodynamics|"
                    r"Commercial Flight Considerations|Commercial Maneuvers|Section\s+[A-Z]|FAA Airman)\b",
                    ln,
                    re.I,
                ) and not re.search(r"\b\d{1,2}-\d{1,3}\.\s*Answer\b", ln):
                    continue
                if re.match(r"^(CHAPTER\s+\d+\s*)?$", ln, re.I):
                    continue
                out.append(ln)
            return out

        ll = _strip_running_headers(ll)
        rl = _strip_running_headers(rl)

        for ln in ll + rl:
            am = re.search(r"\b(\d{1,2}-\d{1,3})\.\s*Answer\s+[A-C8]\b", ln)
            if am:
                qid_page_map.setdefault(am.group(1), pno + 1)

        left_lines.extend(ll)
        right_lines.extend(rl)

    doc.close()
    return left_lines, right_lines, qid_page_map


def clean_acs(code: str) -> str:
    if not code:
        return ""
    code = code.strip().rstrip(",.;:")
    # Fix OCR 'Kl' -> 'K1', 'l' inside element numbers
    code = re.sub(r"\.Kl\b", ".K1", code)
    code = re.sub(r"\.K(\d)l\b", r".K\g<1>1", code)
    code = re.sub(r"\.([A-Z])l([a-z*]?)\b", r".\g<1>1\2", code)
    code = re.sub(r"\.II\.([A-Z])", r".II.\1", code)
    code = re.sub(r"\.11\.", ".II.", code)
    code = re.sub(r"\.1\.", ".I.", code)
    code = re.sub(r"\s+", " ", code)
    return code


def clean_text(s: str) -> str:
    if not s:
        return ""
    s = s.replace("\u00ad", "").replace("\ufb01", "fi").replace("\ufb02", "fl")
    s = s.replace("\u2018", "'").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = s.replace("\u2014", " — ").replace("\u2013", "-")
    s = re.sub(r"-\s+([a-z])", r"\1", s)  # re-join hyphenated line breaks conservatively? Careful!
    # Undo accidental destruction of option/unit patterns? Better: avoid blind hyphen joining!
    s = re.sub(r"\s+", " ", s).strip()
    for pat, repl in OCR_WORD_FIXES:
        s = pat.sub(repl, s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+([,.;:?!])", r"\1", s)
    return s


def clean_text_safe(s: str) -> str:
    if not s:
        return ""
    s = s.replace("\u00ad", "").replace("\ufb01", "fi").replace("\ufb02", "fl")
    s = s.replace("\u2018", "'").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    s = s.replace("\u2013", "-")
    s = re.sub(r"\s+", " ", s).strip()
    for pat, repl in OCR_WORD_FIXES:
        s = pat.sub(repl, s)
    # Fix OCR space before degree/punctuation
    s = re.sub(r"\s+°", "°", s)
    s = re.sub(r"\s+([,.;:?!])", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _is_valid_qid(qid: str, mode: str) -> bool:
    ch, num = qid.split("-")
    ch_i, num_i = int(ch), int(num)
    if num_i < 1 or num_i > 220:
        return False
    if mode == "cpl":
        return ch_i in {1, 2, 3, 9, 11, 12, 13, 14}
    return 1 <= ch_i <= 14


QID_START_RE = re.compile(
    r"^(?:[A-Za-z][A-Za-z\s&]+?(?:CHAPTER\s+\d+\s+)?)?"
    r"(\d{1,2}-\d{1,3})"
    r"(?:\s+((?:CA|IR|PA|PLT)[A-Z0-9.,\s*lI\-]*))?$"
)
ACS_LINE_RE = re.compile(r"^((?:CA|IR|PA)\.[IVX1l]+\.[A-Z0-9.,\s*lI]+|PLT\d+)\s*$")
INLINE_ANS_KEY_RE = re.compile(r"^\d{1,2}-\d{1,3}\.\s*Answer\s+[A-C8]\b", re.I)
OPTION_SPLIT_RE = re.compile(
    r"(?:^|\n)\s*([A-C])\s*[-\u2013\u2014.]\s*(.*?)(?=\n\s*[A-C]\s*[-\u2013\u2014.]|\Z)",
    re.DOTALL,
)
ANS_KEY_RE = re.compile(
    r"(?:^|\n)\s*(\d{1,2}-\d{1,3})\.\s*Answer\s+([A-C8])[\.,:]?\s*(.*?)(?=\n\s*\d{1,2}-\d{1,3}\.\s*Answer\s+[A-C8][\.,:]?|\Z)",
    re.DOTALL | re.I,
)


def parse_answers_text(right_text: str, mode: str) -> dict[str, dict]:
    answers: dict[str, dict] = {}
    for m in ANS_KEY_RE.finditer(right_text):
        qid = m.group(1)
        if not _is_valid_qid(qid, mode):
            continue
        ans = m.group(2).upper()
        if ans == "8":
            ans = "B"
        raw_exp = m.group(3)
        # Drop leading standalone chapter/section footer lines leaked at bottom of column
        exp_lines = []
        for ln in raw_exp.split("\n"):
            ls = ln.strip()
            if not ls:
                continue
            if re.match(r"^(CHAPTER\s+\d+|Section\s+[A-Z]\b.*|Building Professional Experience|Principles of Instrument Flight|The Flight Environment|Meteorology|Advanced Systems|Aerodynamics and Performance Limitations|Commercial Flight Considerations|Commercial Maneuvers|MuPDF error)", ls, re.I):
                continue
            # Also drop stray page number marker like "1-17" alone at end of page
            if re.match(r"^\d{1,2}-\d{1,3}$", ls):
                continue
            exp_lines.append(ls)
        exp = clean_text_safe(" ".join(exp_lines))
        # Guard against next-question text leaking into explanation
        exp = re.split(r"\s+\d{1,2}-\d{1,3}\s+(?:CA|IR|PA|PLT)\b", exp)[0].strip()
        if qid not in answers or len(exp) > len(answers[qid]["explanation"]):
            answers[qid] = {"correct": ans, "explanation": exp}
    return answers


def parse_questions_lines(lines: list[str], mode: str, valid_qids: set[str] | None = None) -> dict[str, dict]:
    """Parse questions cleanly from left-column lines."""
    # Group lines into candidate question chunks anchored on QIDs
    anchors: list[tuple[int, str, str]] = []  # (line_idx, qid, inline_acs)
    for i, ln in enumerate(lines):
        ls = ln.strip()
        if not ls or INLINE_ANS_KEY_RE.match(ls):
            continue
        # Match bare "1-16" or "1-16 CA.I.A.K2" or "Aerodynamics... CHAPTER 12 12-44 CA.I.D.K3a"
        m = re.match(r"^(?:.{0,80}?CHAPTER\s+\d+\s+)?(\d{1,2}-\d{1,3})(?:\s+(.*))?$", ls)
        if not m:
            continue
        qid = m.group(1)
        rest = (m.group(2) or "").strip()
        if not _is_valid_qid(qid, mode):
            continue
        # Reject page-header numbers like "9-66" when followed by nothing and NOT in valid_qids
        if valid_qids is not None and qid not in valid_qids:
            continue
        # If rest is present, make sure it starts with an ACS code (avoid "1-3 through 1-5" or ratios)
        if rest and not re.match(r"^(?:CA|IR|PA|PLT)[\.\d]", rest):
            continue
        anchors.append((i, qid, rest))

    questions: dict[str, dict] = {}
    for idx, (start_i, qid, inline_acs) in enumerate(anchors):
        end_i = anchors[idx + 1][0] if idx + 1 < len(anchors) else len(lines)
        chunk_lines = lines[start_i + 1 : end_i]

        plt_parts = [clean_acs(inline_acs)] if inline_acs else []
        body_lines: list[str] = []
        started_body = False
        for ln in chunk_lines:
            ls = ln.strip()
            if not ls:
                continue
            if INLINE_ANS_KEY_RE.match(ls):
                continue
            if re.match(r"^(CHAPTER\s+\d+|Section\s+[A-Z]\b.*|Building Professional Experience|Principles of Instrument Flight|The Flight Environment|Meteorology|Advanced Systems|Aerodynamics and Per[fl]ormance Limitations|Commercial Flight Considerations|Commercial Maneuvers|MuPDF error)", ls, re.I):
                continue
            if not started_body and ACS_LINE_RE.match(ls):
                plt_parts.append(clean_acs(ls))
                continue
            if not started_body and re.match(r"^((?:CA|eA|IR|PA)\.[A-Za-z0-9.,\s*lI\-]+)$", ls) and len(ls) < 55 and "?" not in ls:
                plt_parts.append(clean_acs(ls.replace("eA.", "CA.").replace(".e.", ".C.")))
                continue
            # Also catch continuation ACS line like "c, CA.I.F.K1"
            if not started_body and re.match(r"^[a-z],\s*(?:CA|IR|PA)\.", ls):
                plt_parts.append(clean_acs(ls))
                continue
            # Skip leaked bare page numbers
            if re.match(r"^\d{1,2}-\d{1,3}$", ls):
                continue
            started_body = True
            body_lines.append(ls)

        # Normalize inline options if OCR put "A - foo B - bar" on one line or junk char before A/B/C
        norm_lines: list[str] = []
        for bl in body_lines:
            # Strip stray OCR bullet/letter immediately before option marker "e A - " or "■ C - "
            bl2 = re.sub(r"^[^\wA-C]{1,3}\s*([A-C])\s*[-\u2013\u2014]?\s+", r"\1 - ", bl)
            bl2 = re.sub(r"^[eio]\s+([A-C])\s+(?=[A-Z0-9])", r"\1 - ", bl2)
            # Split inline option starts like " ... B - " or " ... C - " if preceded by period/space
            bl2 = re.sub(r"(?<=[.?!])\s+([BC])\s*[-\u2013\u2014]\s+", r"\n\1 - ", bl2)
            bl2 = re.sub(r"^([A-C])\s*[-\u2013\u2014]\s*", r"\1 - ", bl2)
            # Fix "C-" without space after C
            bl2 = re.sub(r"^([A-C])-\s*", r"\1 - ", bl2)
            norm_lines.extend(bl2.split("\n"))

        remaining = "\n".join(norm_lines).strip()
        # Handle OCR where option A uses dot or missing hyphen after A? Only fallback if standard regex fails
        opt_matches = list(OPTION_SPLIT_RE.finditer(remaining))
        if len(opt_matches) < 2:
            # Try looser option pattern allowing A - / A— / A  (rare OCR drop)
            loose = list(
                re.finditer(
                    r"(?:^|\n)\s*([A-C])\s*[-\u2013\u2014~•·]\s*(.*?)(?=\n\s*[A-C]\s*[-\u2013\u2014~•·]|\Z)",
                    remaining,
                    re.DOTALL,
                )
            )
            if len(loose) >= 2:
                opt_matches = loose

        if len(opt_matches) < 2:
            continue

        q_text = clean_text_safe(remaining[: opt_matches[0].start()])
        # Strip any accidental leading answer leak ("1-1. Answer B. GFDIC ... ")
        q_text = re.sub(r"^\d{1,2}-\d{1,3}\.\s*Answer\s+[A-C]\.\s*(?:[A-Z0-9,\s]+)?", "", q_text, flags=re.I).strip()
        # Strip accidental leading chapter header
        q_text = re.sub(
            r"^[A-Za-z][^\n]{0,60}?CHAPTER\s+\d+[\s\d\-]*(?:(?:CA|IR|PA)\.[A-Z0-9.,\s*]+)?\s*",
            "",
            q_text,
            flags=re.I,
        ).strip()
        if len(q_text) < 12:
            continue

        options: dict[str, str] = {}
        for om in opt_matches:
            letter = om.group(1).upper()
            val = clean_text_safe(om.group(2))
            # Strip trailing section/chapter bleed in last option
            val = re.sub(r"\s+(?:Section\s+[A-Z]|CHAPTER\s+\d+|Building Professional|Principles of Instrument|The Flight Environment|Commercial Flight|Commercial Maneuvers|Advanced Systems|Aerodynamics and Per[fl]ormance).*$", "", val, flags=re.I).strip()
            val = re.sub(r"\s+\d{1,2}-\d{1,3}$", "", val).strip()
            # Stop option C if an orphan trailing note/header sneaks in
            if val:
                options[letter] = val

        if len(options) < 2:
            continue

        # Prefer entry with 3 options and longer text if QID appears twice
        prev = questions.get(qid)
        cand = {
            "id": qid,
            "plt": ", ".join(p for p in plt_parts if p),
            "text": q_text,
            "options": options,
        }
        if prev is None or (len(options) > len(prev["options"])) or (
            len(options) == len(prev["options"]) and len(q_text) > len(prev["text"])
        ):
            questions[qid] = cand

    return questions


def _extract_figure_refs(text: str, explanation: str) -> list[int]:
    refs: list[int] = []
    for src in (text, explanation):
        for m in re.finditer(r"Refer to [Ff]igure[s]?\s+([0-9][0-9\s,and\-]{0,20})", src):
            raw = re.sub(r"(\d)\s+(\d)", r"\1\2", m.group(1))
            for n in re.findall(r"\d+", raw):
                ni = int(n)
                if 1 <= ni <= 300 and ni not in refs:
                    refs.append(ni)
        # Fallback: "Figure N" inside stem if explicit "Refer to" OCR dropped
        if src is text and not refs:
            for m in re.finditer(r"\bFigure\s+(\d{1,3})\b", src):
                ni = int(m.group(1))
                if 1 <= ni <= 300 and ni not in refs:
                    refs.append(ni)
    return refs


def extract(pdf_path: Path, output_path: Path, mode: str, audit: bool) -> dict:
    left_lines, right_lines, qid_pages = _collect_columns_word_level(pdf_path)
    print(f"  Left lines: {len(left_lines):,} | Right lines: {len(right_lines):,}", flush=True)

    right_text = "\n".join(right_lines)
    answers = parse_answers_text(right_text, mode=mode)
    print(f"  Parsed answer keys from right col: {len(answers)}", flush=True)

    # Also catch rare answer keys that landed in left column
    left_text = "\n".join(left_lines)
    for k, v in parse_answers_text(left_text, mode=mode).items():
        if k not in answers:
            answers[k] = v
    print(f"  Total answer keys (incl. left fallback): {len(answers)}", flush=True)

    questions = parse_questions_lines(left_lines, mode=mode, valid_qids=set(answers.keys()))
    print(f"  Parsed questions from left col: {len(questions)}", flush=True)

    # Check unmatched answer keys — retry parsing right_lines in case column flip put stem on right
    unmatched = sorted(
        set(answers.keys()) - set(questions.keys()),
        key=lambda s: [int(x) for x in s.split("-")],
    )
    if unmatched:
        # Also attempt loose pass on BOTH columns concatenated without valid_qids filter restriction
        extra_qs = parse_questions_lines(right_lines, mode=mode, valid_qids=set(unmatched))
        for qid, qobj in extra_qs.items():
            if qid not in questions:
                questions[qid] = qobj
        unmatched = sorted(
            set(answers.keys()) - set(questions.keys()),
            key=lambda s: [int(x) for x in s.split("-")],
        )

    cat_map = CPL_CATEGORIES if mode == "cpl" else IR_CATEGORIES
    final: list[dict] = []
    for qid in sorted(questions.keys(), key=lambda s: [int(x) for x in s.split("-")]):
        if qid not in answers:
            continue
        q = questions[qid]
        ans = answers[qid]
        ch = qid.split("-")[0]
        fig_refs = _extract_figure_refs(q["text"], ans["explanation"])
        rec: dict = {
            "id": qid,
            "plt": q["plt"],
            "category": cat_map.get(ch, f"Chapter {ch}"),
            "text": q["text"],
            "options": q["options"],
            "correct": ans["correct"],
            "explanation": ans["explanation"],
        }
        if fig_refs:
            rec["figureRef"] = fig_refs[0]
            if len(fig_refs) > 1:
                rec["figureRefs"] = fig_refs
        final.append(rec)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(final, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"  Saved {len(final)} questions -> {output_path}", flush=True)

    # Audit summary
    ch_counts = Counter(q["id"].split("-")[0] for q in final)
    leaks = [q["id"] for q in final if re.search(r"Answer\s+[A-C]\.", q["text"], re.I)]
    two_opt = [q["id"] for q in final if len(q["options"]) < 3]
    short_exp = [q["id"] for q in final if len(q["explanation"]) < 15]
    all_figs = sorted({f for q in final for f in ([q["figureRef"]] if "figureRef" in q else []) + q.get("figureRefs", [])})

    report = {
        "mode": mode,
        "pdf": str(pdf_path),
        "total_answer_keys": len(answers),
        "total_extracted": len(final),
        "unmatched_qids": unmatched,
        "unmatched_pages": {u: qid_pages.get(u) for u in unmatched},
        "chapters": sorted(ch_counts.items(), key=lambda kv: int(kv[0])),
        "answer_leaks_in_stem": leaks,
        "under_3_options": two_opt,
        "short_explanations": short_exp,
        "with_figureRef": sum(1 for q in final if "figureRef" in q),
        "unique_figures": all_figs,
    }
    if audit:
        print("\n=== AUDIT REPORT ===", flush=True)
        print(json.dumps(report, indent=2), flush=True)
    return report


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["cpl", "ir"], required=True)
    parser.add_argument("--pdf", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--audit", action="store_true")
    args = parser.parse_args()
    extract(Path(args.pdf), Path(args.out), mode=args.mode, audit=args.audit)


if __name__ == "__main__":
    main()
