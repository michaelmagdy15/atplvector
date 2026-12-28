#!/usr/bin/env node
/**
 * Builds offline study artifacts from the FAA question banks:
 *  - exports/FAA_Question_Bank.xlsx (+ public/downloads copy)
 *  - exports/FAA_Question_Finder.html (+ public/downloads copy)
 *  - public/offline/questions.json data pack
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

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
  const parts = String(id).split('-');
  return parts.length >= 2 ? parts[1] : parts[0];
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
const wb = XLSX.utils.book_new();
const summaryRows = [
  ['FAA Test Guide — Offline Question Bank'],
  ['Generated', offlinePack.generatedAt],
  [],
  ['Exam', 'Questions', 'Chapters', 'With Figures'],
];
for (const mode of MODES) {
  const m = offlineModes[mode];
  const qs = m.questions;
  summaryRows.push([
    MODE_LABELS[mode] + ' (' + mode.toUpperCase() + ')',
    qs.length,
    m.chapters.length,
    qs.filter(q => q.figures.length > 0).length,
  ]);
}
summaryRows.push(['Total', allQuestions.length, '', allQuestions.filter(q => q.figures.length > 0).length]);
summaryRows.push([]);
summaryRows.push(['Tip: use the mode sheets (PPL / IR / CPL / Airline / C172) or the All Questions sheet. Correct answer is in column I and full answer text in column J.']);
const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
wsSummary['!cols'] = [{ wch: 36 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

const HEADERS = ['ID', 'Chapter', 'Category', 'Question', 'A', 'B', 'C', 'D', 'Correct', 'Correct Answer', 'Explanation', 'Figure'];
const questionRow = (q) => [
  q.id,
  q.chapter + ' - ' + q.chapterTitle,
  q.category,
  q.text,
  q.options.A || '',
  q.options.B || '',
  q.options.C || '',
  q.options.D || '',
  q.correct,
  q.answerText,
  q.explanation,
  q.figures.join(', '),
];
const addQuestionSheet = (name, qs) => {
  const rows = [HEADERS, ...qs.map(questionRow)];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 10 }, { wch: 28 }, { wch: 28 }, { wch: 60 },
    { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 },
    { wch: 9 }, { wch: 36 }, { wch: 70 }, { wch: 10 },
  ];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, rows.length - 1), c: HEADERS.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, ws, name);
};
for (const mode of MODES) addQuestionSheet(MODE_SHEETS[mode], offlineModes[mode].questions);
const allRows = [
  ['Mode', ...HEADERS],
  ...allQuestions.map(q => [q.mode.toUpperCase(), ...questionRow(q)]),
];
const wsAll = XLSX.utils.aoa_to_sheet(allRows);
wsAll['!cols'] = [
  { wch: 8 }, { wch: 10 }, { wch: 28 }, { wch: 28 }, { wch: 60 },
  { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 },
  { wch: 9 }, { wch: 36 }, { wch: 70 }, { wch: 10 },
];
wsAll['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, allRows.length - 1), c: allRows[0].length - 1 } }) };
XLSX.utils.book_append_sheet(wb, wsAll, 'All Questions');

const excelBuffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });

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
fs.writeFileSync(xlsxPath, excelBuffer);
fs.writeFileSync(finderPath, finderHtml);
fs.copyFileSync(xlsxPath, path.join(root, 'public/downloads/FAA_Question_Bank.xlsx'));
fs.copyFileSync(finderPath, path.join(root, 'public/downloads/FAA_Question_Finder.html'));

console.log('Built FAA offline artifacts:');
console.log('  questions:', allQuestions.length, 'across', MODES.length, 'modes');
console.log('  offline data:', path.relative(root, path.join(offlineDir, 'questions.json')), Math.round(fs.statSync(path.join(offlineDir, 'questions.json')).size / 1024) + ' KB');
console.log('  excel:', path.relative(root, xlsxPath), Math.round(excelBuffer.length / 1024) + ' KB');
console.log('  finder:', path.relative(root, finderPath), Math.round(Buffer.byteLength(finderHtml) / 1024) + ' KB');
