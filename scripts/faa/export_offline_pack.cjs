#!/usr/bin/env node
/**
 * Builds offline study artifacts from the FAA question banks:
 *  - exports/FAA_Question_Bank.xlsx (+ public/downloads copy)
 *  - exports/FAA_Question_Finder.html (+ public/downloads copy)
 *  - public/offline/questions.json data pack
 */
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const root = path.resolve(__dirname, '../..');
const bankDir = path.join(root, 'public/question-bank/faa');

const MODES = ['ppl', 'ir', 'cpl', 'airline', 'c172'];
const MODE_LABELS = {
  ppl: 'Private Pilot (PPL)',
  ir: 'Instrument Rating (IR)',
  cpl: 'Commercial Pilot (CPL)',
  airline: 'Airline Transport (ATPL)',
  c172: 'Cessna 172',
};
const MODE_SHEETS = { ppl: 'PPL', ir: 'IR', cpl: 'CPL', airline: 'Airline', c172: 'C172' };
const CHAPTER_TITLES = {
  ppl: {
    '1': 'Aviation Fundamentals', '2': 'Aircraft Systems', '3': 'Aerodynamics',
    '4': 'Flight Environment', '5': 'Weather', '6': 'Flight Instruments',
    '7': 'Navigation', '8': 'Cross-Country Flying', '9': 'Night Flying',
    '10': 'Emergency Procedures', '11': 'Special Operations', '12': 'Regulations & Airspace',
  },
  ir: {
    '1': 'Building Professional Experience', '2': 'Principles of Instrument Flight', '3': 'The Flight Environment',
    '4': 'Departure', '5': 'Enroute', '6': 'Arrival', '7': 'Approach', '8': 'Instrument Approaches',
    '9': 'Meteorology', '10': 'IFR Flight Considerations', '11': 'Federal Aviation Regulations',
  },
  cpl: {
    '1': 'Building Professional Experience', '2': 'Principles of Instrument Flight', '3': 'The Flight Environment',
    '9': 'Meteorology', '11': 'Advanced Systems', '12': 'Aerodynamics & Performance Limitations',
    '13': 'Commercial Flight Considerations', '14': 'Commercial Maneuvers',
  },
  airline: {
    '1': 'Performance', '2': 'Meteorology', '3': 'Aerodynamics', '4': 'Flight Controls',
    '5': 'Instrument Navigation', '6': 'Weight and Balance', '7': 'Flight Planning',
    '8': 'Jeppesen', '9': 'ATC', '10': 'Propulsion System',
  },
  c172: {},
};

const figureNumbers = (dir) => new Set(
  (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter(f => /^figure_\d+\.jpg$/.test(f))
    .map(f => parseInt(f.match(/\d+/)[0], 10))
);
const figureManifest = {
  ppl: [...figureNumbers(path.join(root, 'src/assets/figures'))].sort((a, b) => a - b),
  ir: [...figureNumbers(path.join(root, 'public/faa-figures/ir'))].sort((a, b) => a - b),
  cpl: [...figureNumbers(path.join(root, 'public/faa-figures/cpl'))].sort((a, b) => a - b),
};

const chapterOf = (id) => {
  const s = String(id);
  const parts = s.split('-');
  if (s.startsWith('airline-')) return parts.length >= 2 ? parts[1] : parts[0];
  return parts[0];
};

const allQuestions = [];
const offlineModes = {};

for (const mode of MODES) {
  const raw = JSON.parse(fs.readFileSync(path.join(bankDir, mode + '_questions.json'), 'utf8'));
  const chapters = {};
  const questions = [];
  for (const q of raw) {
    const chapter = chapterOf(q.id);
    if (!chapters[chapter]) {
      const title = CHAPTER_TITLES[mode][chapter] || (mode === 'c172' ? (q.category || ('Chapter ' + chapter)) : ('Chapter ' + chapter));
      chapters[chapter] = { id: chapter, title, total: 0 };
    }
    chapters[chapter].total++;
    const options = q.options || {};
    const answerText = typeof options[q.correct] === 'string' ? options[q.correct] : '';
    const figRefs = new Set();
    if (typeof q.figureRef === 'number') figRefs.add(q.figureRef);
    if (Array.isArray(q.figureRefs)) q.figureRefs.forEach(n => { if (typeof n === 'number') figRefs.add(n); });
    const textRefs = String(q.text || '').match(/[Ff]igures?\.?\s*(\d{1,3}(?:[A-Za-z]?)(?:\s*(?:,|&|\band\b|\bto\b)\s*\d{1,3}[A-Za-z]?)*)/g) || [];
    for (const chunk of textRefs) {
      const nums = chunk.match(/\d{1,3}/g) || [];
      nums.forEach(n => figRefs.add(parseInt(n, 10)));
    }
    const figures = [...figRefs].filter(n => n > 0);
    const normalized = {
      mode,
      modeLabel: MODE_LABELS[mode],
      id: String(q.id),
      chapter,
      chapterTitle: chapters[chapter].title,
      category: q.category || '',
      plt: q.plt || '',
      text: q.text,
      options,
      correct: q.correct,
      answerText,
      explanation: q.explanation || '',
      figures,
    };
    questions.push(normalized);
    allQuestions.push(normalized);
  }
  offlineModes[mode] = {
    label: MODE_LABELS[mode],
    chapters: Object.values(chapters).sort((a, b) => parseInt(a.id, 10) - parseInt(b.id, 10)),
    questions,
  };
}

const offlinePack = {
  generatedAt: new Date().toISOString(),
  modeLabels: MODE_LABELS,
  figureManifest,
  modes: offlineModes,
};

// ---------- Excel workbook ----------
async function buildExcelWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FAA Test Guide Offline';
  wb.created = new Date();
  wb.modified = new Date();
  if (wb.calcProperties) wb.calcProperties.fullCalcOnLoad = true;

  const COLORS = {
    titleBg: 'FF0B1220',
    headerBg: 'FF1E40AF',
    headerBg2: 'FF0F766E',
    subBg: 'FFE2E8F0',
    inputBg: 'FFFFFBEB',
    formulaBg: 'FFF0F9FF',
    answerBg: 'FFECFDF5',
    border: 'FFCBD5E1',
    text: 'FF0F172A',
    muted: 'FF64748B',
    link: 'FF0369A1',
    white: 'FFFFFFFF',
  };

  const borderSide = { style: 'thin', color: { argb: COLORS.border } };
  const thinBorder = { top: borderSide, left: borderSide, bottom: borderSide, right: borderSide };
  const headerBorder = { top: borderSide, left: borderSide, bottom: borderSide, right: borderSide };

  const styleTitle = (ws, range, text, colCount) => {
    ws.mergeCells(range);
    const cell = ws.getCell(range.split(':')[0]);
    cell.value = text;
    cell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: COLORS.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.titleBg } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    const row = cell.row;
    ws.getRow(row).height = 30;
  };

  const styleSection = (ws, rowNum, colCount, text, bg) => {
    ws.mergeCells(1, rowNum, 1, colCount);
    // mergeCells above wrong signature (number args) fix below
  };

  const mergeRow = (ws, rowNum, colCount, text, opts) => {
    ws.mergeCells(rowNum, 1, rowNum, colCount);
    const cell = ws.getCell(rowNum, 1);
    cell.value = text;
    cell.font = opts.font || { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.text } };
    if (opts.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: !!opts.wrap };
    ws.getRow(rowNum).height = opts.height || 22;
  };

  const styleHeaderRow = (ws, rowNum, colCount, fillColor) => {
    const row = ws.getRow(rowNum);
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillColor || COLORS.headerBg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = headerBorder;
    }
    row.height = 24;
  };

  const linkCell = (cell, targetSheet, targetCell, label) => {
    const safeTarget = "'" + targetSheet.replace(/'/g, "''") + "'!" + (targetCell || 'A1');
    cell.value = { formula: 'HYPERLINK("#' + safeTarget + '","' + label.replace(/"/g, '""') + '")', result: label };
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.link }, underline: true };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  };

  const estimateHeight = (q) => {
    const optLens = ['A', 'B', 'C', 'D'].map(k => (q.options && q.options[k] ? String(q.options[k]).length : 0));
    const lines = Math.max(
      1,
      Math.ceil(String(q.text || '').length / 58),
      Math.ceil(Math.max.apply(null, optLens) / 30),
      Math.ceil(String(q.explanation || '').length / 78)
    );
    return Math.min(330, Math.max(30, lines * 14 + 8));
  };

  const chapterSheetName = (mode, chapterId) => MODE_SHEETS[mode] + ' ' + String(chapterId).padStart(2, '0');
  const overviewSheetName = (mode) => MODE_SHEETS[mode] + ' Overview';

  const chapterSheetNames = {};
  const modeStats = {};
  for (const mode of MODES) {
    const m = offlineModes[mode];
    const withFigures = m.questions.filter(q => q.figures.length > 0).length;
    modeStats[mode] = { label: MODE_LABELS[mode], total: m.questions.length, chapters: m.chapters.length, withFigures: withFigures };
    for (const ch of m.chapters) chapterSheetNames[mode + ':' + ch.id] = chapterSheetName(mode, ch.id);
  }

  // ---- Start Here / Home ----
  const home = wb.addWorksheet('Start Here', { views: [{ state: 'frozen', ySplit: 4 }] });
  home.columns = [{ width: 28 }, { width: 11 }, { width: 50 }, { width: 12 }, { width: 16 }];
  styleTitle(home, 'A1:E1', 'FAA Test Guide — Offline Question Bank');
  home.mergeCells('A2:E2');
  home.getCell('A2').value = 'Generated ' + offlinePack.generatedAt.slice(0, 10) + ' · ' + allQuestions.length + ' questions · ' + MODES.length + ' exams · categorized by chapter';
  home.getCell('A2').font = { name: 'Calibri', size: 11, color: { argb: COLORS.muted } };
  home.getCell('A2').alignment = { vertical: 'middle', indent: 1 };
  home.getRow(2).height = 20;
  home.mergeCells('A3:E3');
  home.getCell('A3').value = 'Tap any blue link to jump to an exam or chapter. In chapter sheets, type A / B / C / D in the yellow "Your Answer" column — the "Check" column immediately marks it correct or wrong. Use the filter arrows on the header row to search or sort.';
  home.getCell('A3').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  home.getCell('A3').alignment = { vertical: 'middle', indent: 1, wrapText: true };
  home.getRow(3).height = 30;

  const summaryHeaderRow = 5;
  ['Exam', 'Questions', 'Chapters', 'With Figures', 'Open Exam'].forEach((h, i) => { home.getCell(summaryHeaderRow, i + 1).value = h; });
  styleHeaderRow(home, summaryHeaderRow, 5);
  let r = summaryHeaderRow + 1;
  for (const mode of MODES) {
    const st = modeStats[mode];
    const row = home.getRow(r);
    row.getCell(1).value = st.label + ' (' + mode.toUpperCase() + ')';
    row.getCell(2).value = st.total;
    row.getCell(3).value = st.chapters;
    row.getCell(4).value = st.withFigures;
    linkCell(row.getCell(5), overviewSheetName(mode), 'A1', 'Open ' + MODE_SHEETS[mode]);
    for (let c = 1; c <= 5; c++) {
      const cell = row.getCell(c);
      if (c === 5) continue;
      cell.font = { name: 'Calibri', size: 11, bold: c === 1, color: { argb: COLORS.text } };
      cell.alignment = { vertical: 'middle', horizontal: c === 1 ? 'left' : 'center' };
      cell.border = thinBorder;
      if (c === 3) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    }
    row.height = 20;
    r++;
  }

  r++;
  mergeRow(home, r, 5, 'All chapters — tap to open a chapter sheet', { fill: COLORS.subBg, height: 22 });
  r++;
  ['Exam', 'Ch #', 'Chapter Title', 'Questions', 'Open Chapter'].forEach((h, i) => { home.getCell(r, i + 1).value = h; });
  styleHeaderRow(home, r, 5, COLORS.headerBg2);
  r++;
  for (const mode of MODES) {
    const m = offlineModes[mode];
    for (const ch of m.chapters) {
      const row = home.getRow(r);
      row.getCell(1).value = MODE_LABELS[mode] + ' (' + mode.toUpperCase() + ')';
      row.getCell(2).value = 'Ch ' + ch.id;
      row.getCell(3).value = ch.title;
      row.getCell(4).value = ch.total;
      linkCell(row.getCell(5), chapterSheetNames[mode + ':' + ch.id], 'A1', 'Open chapter');
      for (let c = 1; c <= 4; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Calibri', size: 10.5, bold: c === 3, color: { argb: COLORS.text } };
        cell.alignment = { vertical: 'middle', horizontal: (c === 2 || c === 4) ? 'center' : 'left', wrapText: c === 3 };
        cell.border = thinBorder;
      }
      row.height = 20;
      r++;
    }
  }
  home.autoFilter = { from: { row: summaryHeaderRow, column: 1 }, to: { row: summaryHeaderRow, column: 5 } };

  // ---- Exam Overview sheets ----
  for (const mode of MODES) {
    const m = offlineModes[mode];
    const st = modeStats[mode];
    const ws = wb.addWorksheet(overviewSheetName(mode), { views: [{ state: 'frozen', ySplit: 4 }] });
    ws.columns = [{ width: 10 }, { width: 54 }, { width: 12 }, { width: 12 }, { width: 16 }];
    styleTitle(ws, 'A1:E1', st.label + ' — Question Bank');
    ws.getRow(2).height = 22;
    linkCell(ws.getCell('A2'), 'Start Here', 'A1', '← Start Here');
    ws.mergeCells('B2:E2');
    ws.getCell('B2').value = st.total + ' questions · ' + st.chapters + ' chapters · ' + st.withFigures + ' with figures';
    ws.getCell('B2').font = { name: 'Calibri', size: 11, color: { argb: COLORS.muted } };
    ws.getCell('B2').alignment = { vertical: 'middle', indent: 1 };
    ws.mergeCells('A3:E3');
    ws.getCell('A3').value = 'Tap a chapter to open it. Each chapter sheet has filters, a "Your Answer" input column and an instant check formula.';
    ws.getCell('A3').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
    ws.getCell('A3').alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(3).height = 20;
    ['Ch #', 'Chapter Title', 'Questions', 'With Figures', 'Open Chapter'].forEach((h, i) => { ws.getCell(4, i + 1).value = h; });
    styleHeaderRow(ws, 4, 5);
    let rr = 5;
    for (const ch of m.chapters) {
      const chQs = chapterQuestionsFor(mode, ch.id);
      const chFigs = chQs.filter(q => q.figures.length > 0).length;
      const row = ws.getRow(rr);
      row.getCell(1).value = ch.id;
      row.getCell(2).value = ch.title;
      row.getCell(3).value = ch.total;
      row.getCell(4).value = chFigs;
      linkCell(row.getCell(5), chapterSheetNames[mode + ':' + ch.id], 'A1', 'Open');
      for (let c = 1; c <= 4; c++) {
        const cell = row.getCell(c);
        cell.font = { name: 'Calibri', size: 11, bold: c === 2, color: { argb: COLORS.text } };
        cell.alignment = { vertical: 'middle', horizontal: (c === 1 || c === 3 || c === 4) ? 'center' : 'left', wrapText: c === 2 };
        cell.border = thinBorder;
      }
      row.height = 21;
      rr++;
    }
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 5 } };
  }

  function chapterQuestionsFor(mode, chapterId) {
    return offlineModes[mode].questions.filter(q => q.chapter === chapterId);
  }

  // ---- Chapter sheets ----
  const HEADERS = ['ID', 'Question', 'A', 'B', 'C', 'D', 'Your Answer', 'Check', 'Correct', 'Correct Answer', 'Explanation', 'Figure', 'Category'];
  const WIDTHS = [9, 52, 26, 26, 26, 26, 12, 25, 9, 32, 64, 9, 22];

  const addChapterSheet = (mode, ch, qs) => {
    const sheetName = chapterSheetNames[mode + ':' + ch.id];
    const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', xSplit: 0, ySplit: 4 }] });
    ws.columns = WIDTHS.map(w => ({ width: w }));
    styleTitle(ws, 'A1:M1', MODE_SHEETS[mode] + ' · Chapter ' + ch.id + ' — ' + ch.title);
    ws.getRow(2).height = 22;
    linkCell(ws.getCell('A2'), 'Start Here', 'A1', '← Start Here');
    ws.getCell('C2').value = qs.length + ' questions';
    ws.getCell('C2').font = { name: 'Calibri', size: 10, color: { argb: COLORS.muted } };
    ws.getCell('C2').alignment = { vertical: 'middle' };
    linkCell(ws.getCell('E2'), overviewSheetName(mode), 'A1', '← ' + MODE_SHEETS[mode] + ' chapters');
    ws.mergeCells('A3:M3');
    ws.getCell('A3').value = 'Type A / B / C / D in "Your Answer" (yellow column) to check yourself instantly. Filter arrows let you search questions or explanations.';
    ws.getCell('A3').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
    ws.getCell('A3').alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(3).height = 19;
    HEADERS.forEach((h, i) => { ws.getCell(4, i + 1).value = h; });
    styleHeaderRow(ws, 4, HEADERS.length);
    // Highlight interactive input header
    const inputHeader = ws.getCell(4, 7);
    inputHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB45309' } };
    const checkHeader = ws.getCell(4, 8);
    checkHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg2 } };

    let rowIdx = 5;
    for (const q of qs) {
      const row = ws.getRow(rowIdx);
      row.getCell(1).value = q.id;
      row.getCell(2).value = q.text;
      row.getCell(3).value = q.options.A || '';
      row.getCell(4).value = q.options.B || '';
      row.getCell(5).value = q.options.C || '';
      row.getCell(6).value = q.options.D || '';
      row.getCell(7).value = '';
      row.getCell(8).value = { formula: 'IF(G' + rowIdx + '="","",IF(UPPER(TRIM(G' + rowIdx + '))=I' + rowIdx + ',"✓ Correct","✗ Incorrect — answer: "&I' + rowIdx + '))', result: '' };
      row.getCell(9).value = q.correct;
      row.getCell(10).value = q.answerText || '';
      row.getCell(11).value = q.explanation || '';
      row.getCell(12).value = q.figures.join(', ');
      row.getCell(13).value = q.category || '';
      row.height = estimateHeight(q);
      for (let c = 1; c <= HEADERS.length; c++) {
        const cell = row.getCell(c);
        cell.border = thinBorder;
        cell.font = { name: 'Calibri', size: 10.5, color: { argb: COLORS.text } };
        cell.alignment = { vertical: 'top', horizontal: (c === 1 || c === 7 || c === 9 || c === 12) ? 'center' : 'left', wrapText: c === 2 || c === 3 || c === 4 || c === 5 || c === 6 || c === 8 || c === 10 || c === 11 };
        if (c === 7) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.inputBg } };
        if (c === 8) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.formulaBg } };
        if (c === 9) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.answerBg } };
          cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF047857' } };
        }
        if (c === 10) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.answerBg } };
      }
      rowIdx++;
    }
    const lastRow = rowIdx - 1;
    if (lastRow >= 5) {
      ws.dataValidations.add('G5:G' + lastRow, {
        type: 'list', allowBlank: true, formulae: ['"A,B,C,D"'],
        showInputMessage: true, promptTitle: 'Your answer', prompt: 'Type A, B, C, or D',
        showErrorMessage: true, errorTitle: 'Invalid answer', error: 'Enter A, B, C, or D',
      });
      ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: HEADERS.length } };
      try {
        ws.addConditionalFormatting({
          ref: 'H5:H' + lastRow,
          rules: [
            { type: 'expression', priority: 1, formulae: ['LEFT(H5,1)="✓"'], style: { font: { bold: true, color: { argb: 'FF065F46' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } } } },
            { type: 'expression', priority: 2, formulae: ['LEFT(H5,1)="✗"'], style: { font: { bold: true, color: { argb: 'FF991B1B' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } } } },
          ],
        });
      } catch (e) {
        console.warn('conditional formatting skipped for', sheetName, e.message);
      }
    }
    return ws;
  };

  for (const mode of MODES) {
    const m = offlineModes[mode];
    for (const ch of m.chapters) {
      addChapterSheet(mode, ch, chapterQuestionsFor(mode, ch.id));
    }
  }

  // ---- All Questions (searchable across everything) ----
  const all = wb.addWorksheet('All Questions', { views: [{ state: 'frozen', xSplit: 0, ySplit: 4 }] });
  const ALL_HEADERS = ['Mode', 'Chapter', 'ID', 'Question', 'A', 'B', 'C', 'D', 'Your Answer', 'Check', 'Correct', 'Correct Answer', 'Explanation', 'Figure', 'Category'];
  const ALL_WIDTHS = [9, 26, 9, 52, 24, 24, 24, 24, 12, 25, 9, 32, 60, 9, 22];
  all.columns = ALL_WIDTHS.map(w => ({ width: w }));
  styleTitle(all, 'A1:O1', 'All Questions — every FAA exam and chapter');
  all.getRow(2).height = 22;
  linkCell(all.getCell('A2'), 'Start Here', 'A1', '← Start Here');
  all.mergeCells('C2:O2');
  all.getCell('C2').value = allQuestions.length + ' questions · filter by Mode, Chapter or keywords to find anything';
  all.getCell('C2').font = { name: 'Calibri', size: 11, color: { argb: COLORS.muted } };
  all.getCell('C2').alignment = { vertical: 'middle', indent: 1 };
  all.mergeCells('A3:O3');
  all.getCell('A3').value = 'Tip: use the Mode or Chapter filter arrows to build your own study set. Type A / B / C / D in "Your Answer" for instant checking.';
  all.getCell('A3').font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  all.getCell('A3').alignment = { vertical: 'middle', indent: 1 };
  all.getRow(3).height = 19;
  ALL_HEADERS.forEach((h, i) => { all.getCell(4, i + 1).value = h; });
  styleHeaderRow(all, 4, ALL_HEADERS.length);
  all.getCell(4, 9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB45309' } };
  all.getCell(4, 10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerBg2 } };
  let ar = 5;
  for (const q of allQuestions) {
    const row = all.getRow(ar);
    row.getCell(1).value = q.mode.toUpperCase();
    row.getCell(2).value = q.chapter + ' - ' + q.chapterTitle;
    row.getCell(3).value = q.id;
    row.getCell(4).value = q.text;
    row.getCell(5).value = q.options.A || '';
    row.getCell(6).value = q.options.B || '';
    row.getCell(7).value = q.options.C || '';
    row.getCell(8).value = q.options.D || '';
    row.getCell(9).value = '';
    row.getCell(10).value = { formula: 'IF(I' + ar + '="","",IF(UPPER(TRIM(I' + ar + '))=K' + ar + ',"✓ Correct","✗ Incorrect — answer: "&K' + ar + '))', result: '' };
    row.getCell(11).value = q.correct;
    row.getCell(12).value = q.answerText || '';
    row.getCell(13).value = q.explanation || '';
    row.getCell(14).value = q.figures.join(', ');
    row.getCell(15).value = q.category || '';
    row.height = estimateHeight(q);
    for (let c = 1; c <= ALL_HEADERS.length; c++) {
      const cell = row.getCell(c);
      cell.border = thinBorder;
      cell.font = { name: 'Calibri', size: 10.5, color: { argb: COLORS.text } };
      cell.alignment = { vertical: 'top', horizontal: (c === 1 || c === 3 || c === 9 || c === 11 || c === 14) ? 'center' : 'left', wrapText: c === 2 || c === 4 || c === 5 || c === 6 || c === 7 || c === 8 || c === 10 || c === 12 || c === 13 };
      if (c === 9) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.inputBg } };
      if (c === 10) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.formulaBg } };
      if (c === 11) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.answerBg } };
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF047857' } };
      }
      if (c === 12) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.answerBg } };
    }
    ar++;
  }
  const lastAll = ar - 1;
  if (lastAll >= 5) {
    all.dataValidations.add('I5:I' + lastAll, {
      type: 'list', allowBlank: true, formulae: ['"A,B,C,D"'],
      showInputMessage: true, promptTitle: 'Your answer', prompt: 'Type A, B, C, or D',
      showErrorMessage: true, errorTitle: 'Invalid answer', error: 'Enter A, B, C, or D',
    });
    all.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: ALL_HEADERS.length } };
    try {
      all.addConditionalFormatting({
        ref: 'J5:J' + lastAll,
        rules: [
          { type: 'expression', priority: 1, formulae: ['LEFT(J5,1)="✓"'], style: { font: { bold: true, color: { argb: 'FF065F46' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } } } },
          { type: 'expression', priority: 2, formulae: ['LEFT(J5,1)="✗"'], style: { font: { bold: true, color: { argb: 'FF991B1B' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } } } },
        ],
      });
    } catch (e) {
      console.warn('conditional formatting skipped for All Questions', e.message);
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

// ---------- Offline app data pack ----------
const offlineDir = path.join(root, 'public/offline');
fs.mkdirSync(offlineDir, { recursive: true });
fs.writeFileSync(path.join(offlineDir, 'questions.json'), JSON.stringify(offlinePack));

// ---------- Windows searchable finder (single self-contained HTML) ----------
const finderData = allQuestions.map(q => ({
  m: q.mode,
  i: q.id,
  c: q.chapter + ' - ' + q.chapterTitle,
  cat: q.category,
  q: q.text,
  o: [q.options.A || '', q.options.B || '', q.options.C || '', q.options.D || ''],
  a: q.correct,
  e: q.explanation,
  f: q.figures.join(', '),
}));
const finderJson = JSON.stringify(finderData).replace(/</g, '\\u003c');
const finderHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>FAA Question Finder</title>
<style>
  :root { color-scheme: dark; --bg:#0b1220; --panel:#111a2e; --border:rgba(255,255,255,.12); --text:#e8eef8; --muted:#93a4bd; --accent:#38bdf8; --ok:#34d399; --bad:#f87171; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
  header { position: sticky; top:0; z-index:5; background:rgba(11,18,32,.96); backdrop-filter:blur(8px); border-bottom:1px solid var(--border); padding:12px 16px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
  h1 { font-size:15px; margin:0 12px 0 0; white-space:nowrap; }
  input, select { background:#0f1a30; color:var(--text); border:1px solid var(--border); border-radius:10px; padding:9px 11px; font-size:14px; outline:none; }
  #search { flex:1; min-width:220px; }
  #search:focus { border-color:var(--accent); box-shadow:0 0 0 2px rgba(56,189,248,.2); }
  .count { color:var(--muted); font-size:12px; white-space:nowrap; }
  main { display:grid; grid-template-columns: minmax(280px, 42%) 1fr; gap:14px; padding:14px 16px 40px; }
  @media (max-width: 800px) { main { grid-template-columns: 1fr; } #detail { position:sticky; top:64px; z-index:4; } }
  #list { display:flex; flex-direction:column; gap:6px; max-height:calc(100vh - 150px); overflow:auto; padding-right:4px; }
  .item { text-align:left; background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:10px 12px; color:var(--text); cursor:pointer; }
  .item:hover { border-color:rgba(56,189,248,.5); }
  .item.active { border-color:var(--accent); background:#12233d; }
  .item .meta { color:var(--muted); font-size:11px; margin-bottom:4px; }
  .item .text { font-size:13px; line-height:1.35; }
  #detail { background:var(--panel); border:1px solid var(--border); border-radius:14px; padding:16px 18px; max-height:calc(100vh - 110px); overflow:auto; }
  .badge { display:inline-block; background:rgba(56,189,248,.15); color:var(--accent); border:1px solid rgba(56,189,248,.35); border-radius:999px; padding:2px 8px; font-size:11px; font-weight:600; margin-right:6px; }
  .qtext { font-size:17px; line-height:1.45; margin:10px 0 14px; font-weight:600; }
  .opt { border:1px solid var(--border); border-radius:9px; padding:9px 11px; margin:6px 0; font-size:14px; line-height:1.4; display:flex; gap:8px; }
  .opt.correct { border-color:rgba(52,211,153,.7); background:rgba(52,211,153,.12); color:#a7f3d0; }
  .opt .k { font-weight:700; min-width:16px; }
  .label { font-size:11px; text-transform:uppercase; letter-spacing:.08em; color:var(--muted); margin:14px 0 5px; font-weight:700; }
  .exp { font-size:13px; line-height:1.55; color:#cbd5e1; white-space:pre-wrap; }
  .empty { color:var(--muted); padding:24px; text-align:center; font-size:14px; }
  .hint { color:var(--muted); font-size:11px; margin-top:10px; }
  button.copy { background:#1b2b45; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:6px 10px; font-size:12px; cursor:pointer; }
</style>
</head>
<body>
<header>
  <h1>FAA Question Finder</h1>
  <input id="search" type="search" placeholder="Search question, answer, explanation, ID…  (Ctrl+K)" autofocus>
  <select id="mode"><option value="all">All exams</option><option value="ppl">PPL</option><option value="ir">IR</option><option value="cpl">CPL</option><option value="airline">Airline</option><option value="c172">C172</option></select>
  <span class="count" id="count"></span>
</header>
<main>
  <div id="list"></div>
  <div id="detail" class="empty">Type to search the FAA question bank.</div>
</main>
<script>
const DATA = ${finderJson};
const searchEl = document.getElementById('search');
const modeEl = document.getElementById('mode');
const listEl = document.getElementById('list');
const detailEl = document.getElementById('detail');
const countEl = document.getElementById('count');
let filtered = [];
let selected = 0;
const norm = s => String(s || '').toLowerCase();
function renderList() {
  listEl.innerHTML = '';
  countEl.textContent = filtered.length + ' match' + (filtered.length === 1 ? '' : 'es');
  const slice = filtered.slice(0, 300);
  slice.forEach((q, idx) => {
    const b = document.createElement('button');
    b.className = 'item' + (idx === selected ? ' active' : '');
    b.innerHTML = '<div class="meta">' + q.m.toUpperCase() + ' · ' + q.i + ' · ' + q.c + '</div><div class="text"></div>';
    b.querySelector('.text').textContent = q.q;
    b.onclick = () => { selected = idx; renderList(); renderDetail(); listEl.scrollTop = 0; if (window.innerWidth <= 800) detailEl.scrollIntoView({behavior:'smooth'}); };
    listEl.appendChild(b);
  });
  if (!filtered.length) { listEl.innerHTML = '<div class="empty">No questions match your search.</div>'; }
}
function renderDetail() {
  const q = filtered[selected];
  if (!q) { detailEl.className = 'empty'; detailEl.textContent = filtered.length ? '' : 'No matches.'; return; }
  detailEl.className = '';
  const opts = ['A','B','C','D'].map((k, i) => q.o[i] ? '<div class="opt' + (q.a === k ? ' correct' : '') + '"><span class="k">' + k + '</span><span></span></div>' : '').join('');
  const copyText = q.m.toUpperCase() + ' ' + q.i + '\\n' + q.q + '\\n' + ['A','B','C','D'].map((k,i)=>q.o[i] ? k + '. ' + q.o[i] : '').filter(Boolean).join('\\n') + '\\nAnswer: ' + q.a + '\\n' + q.e;
  detailEl.innerHTML = '<div><span class="badge">' + q.m.toUpperCase() + '</span><span class="badge">' + q.i + '</span><span class="badge">' + q.c + '</span>' + (q.f ? '<span class="badge">Figure ' + q.f + '</span>' : '') + '</div>' +
    '<div class="qtext"></div>' +
    opts +
    '<div class="label">Answer: ' + q.a + '</div>' +
    '<div class="exp" id="exp"></div>' +
    '<div style="margin-top:12px"><button class="copy" id="copyBtn">Copy question + answer</button></div>' +
    '<div class="hint">↑/↓ select · Esc clears search · Use ↑/↓ arrows to navigate</div>';
  detailEl.querySelector('.qtext').textContent = q.q;
  const optEls = detailEl.querySelectorAll('.opt span:last-child');
  ['A','B','C','D'].forEach((k, i) => { if (optEls[i] && q.o[i]) optEls[i].textContent = q.o[i]; });
  document.getElementById('exp').textContent = q.e || '(No explanation)';
  document.getElementById('copyBtn').onclick = () => { navigator.clipboard.writeText(copyText).catch(()=>{}); document.getElementById('copyBtn').textContent = 'Copied ✓'; setTimeout(()=>{ const b=document.getElementById('copyBtn'); if(b) b.textContent='Copy question + answer'; }, 1200); };
}
function applyFilter() {
  const terms = norm(searchEl.value).trim().split(/\s+/).filter(Boolean);
  const mode = modeEl.value;
  filtered = DATA.filter(q => {
    if (mode !== 'all' && q.m !== mode) return false;
    if (!terms.length) return true;
    const hay = norm(q.q + ' ' + q.o.join(' ') + ' ' + q.a + ' ' + q.e + ' ' + q.i + ' ' + q.c + ' ' + q.cat + ' ' + q.m);
    return terms.every(t => hay.includes(t));
  });
  selected = 0;
  renderList();
  renderDetail();
}
searchEl.addEventListener('input', applyFilter);
modeEl.addEventListener('change', applyFilter);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchEl.focus(); searchEl.select(); return; }
  if (e.key === 'Escape') { searchEl.value = ''; applyFilter(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); selected = Math.min(filtered.length - 1, selected + 1); renderList(); renderDetail(); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); selected = Math.max(0, selected - 1); renderList(); renderDetail(); return; }
});
applyFilter();
</script>
</body>
</html>`;
fs.mkdirSync(path.join(root, 'exports'), { recursive: true });
fs.mkdirSync(path.join(root, 'public/downloads'), { recursive: true });
const xlsxPath = path.join(root, 'exports/FAA_Question_Bank.xlsx');
const finderPath = path.join(root, 'exports/FAA_Question_Finder.html');
fs.writeFileSync(finderPath, finderHtml);
fs.copyFileSync(finderPath, path.join(root, 'public/downloads/FAA_Question_Finder.html'));

buildExcelWorkbook().then((excelBuffer) => {
  fs.writeFileSync(xlsxPath, excelBuffer);
  fs.copyFileSync(xlsxPath, path.join(root, 'public/downloads/FAA_Question_Bank.xlsx'));
  console.log('Built FAA offline artifacts:');
  console.log('  questions:', allQuestions.length, 'across', MODES.length, 'modes');
  console.log('  offline data:', path.relative(root, path.join(offlineDir, 'questions.json')), Math.round(fs.statSync(path.join(offlineDir, 'questions.json')).size / 1024) + ' KB');
  console.log('  excel:', path.relative(root, xlsxPath), Math.round(excelBuffer.length / 1024) + ' KB');
  console.log('  finder:', path.relative(root, finderPath), Math.round(Buffer.byteLength(finderHtml) / 1024) + ' KB');
}).catch((err) => { console.error('Excel build failed:', err); process.exit(1); });
