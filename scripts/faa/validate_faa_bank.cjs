#!/usr/bin/env node
/**
 * Validates FAA question banks + figure assets. Run: npm run validate:faa
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const bankDir = path.join(root, 'public/question-bank/faa');
const modes = ['ppl', 'ir', 'cpl', 'airline', 'c172'];

const irDir = path.join(root, 'public/faa-figures/ir');
const cplDir = path.join(root, 'public/faa-figures/cpl');
const pplDir = path.join(root, 'src/assets/figures');
const figureNumbers = (dir) => new Set(
  (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter(f => /^figure_\d+\.jpg$/.test(f))
    .map(f => parseInt(f.match(/\d+/)[0], 10))
);
const figuresOnDisk = { ppl: figureNumbers(pplDir), ir: figureNumbers(irDir), cpl: figureNumbers(cplDir) };
const figureNumbersFromText = (text) => {
  const refs = new Set();
  const re = /[Ff]igures?\.?\s*(\d{1,3}[A-Za-z]?(?:\s*(?:,|&|\band\b|\bto\b)\s*\d{1,3}[A-Za-z]?)*)/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    for (const n of (m[1].match(/\d{1,3}/g) || [])) refs.add(parseInt(n, 10));
  }
  return [...refs];
};

let errors = [];
let warnings = [];
for (const mode of modes) {
  const file = path.join(bankDir, mode + '_questions.json');
  const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
  const ids = new Set();
  const stems = new Map();
  for (const q of arr) {
    const tag = mode + ' ' + (q && q.id);
    if (!q || typeof q.id !== 'string' || !q.id.trim()) { errors.push(tag + ': missing id'); continue; }
    if (ids.has(q.id)) errors.push(tag + ': duplicate id');
    ids.add(q.id);
    if (!/^[a-z]+-\d+-\d+$/.test(mode === 'airline' ? 'airline-' + q.id.split('-').slice(1).join('-') : mode + '-' + q.id)) {
      // permissive id shape check only for warnings
    }
    if (typeof q.text !== 'string' || !q.text.trim()) errors.push(tag + ': empty question text');
    if (!q.options || typeof q.options !== 'object') { errors.push(tag + ': missing options'); continue; }
    if (!['A', 'B', 'C', 'D'].includes(q.correct)) errors.push(tag + ': invalid correct key ' + q.correct);
    else if (typeof q.options[q.correct] !== 'string' || !q.options[q.correct].trim()) errors.push(tag + ': correct option missing (' + q.correct + ')');
    const values = Object.values(q.options).filter(v => typeof v === 'string' && v.trim());
    if (values.length < 3) errors.push(tag + ': fewer than 3 options');
    if (new Set(values.map(v => v.trim().toLowerCase())).size !== values.length) errors.push(tag + ': duplicate option text');
    const exp = String(q.explanation || '');
    if (!exp.trim()) errors.push(tag + ': empty explanation');
    if (/\bPLT\d{3}\b/.test(exp)) errors.push(tag + ': explanation contains source PLT code');
    if (/\bTBD\b/.test(exp + ' ' + q.text)) errors.push(tag + ': contains TBD placeholder');
    if (/\s(?:Section|Chapter)\s+[A-Z0-9]+\s+-\s+/i.test(exp) || /\s\d{1,3}-\d{1,3}\s+[A-Z]{2,4}\d{3}\b/.test(exp)) {
      errors.push(tag + ': explanation contains page/question bleed');
    }
    // figure refs: text numbers should be included in figureRef/figureRefs
    const textFigs = typeof q.text === 'string' && /[Ff]igures?\s+\d/.test(q.text) ? figureNumbersFromText(q.text) : [];
    const declared = new Set([...(q.figureRef ? [q.figureRef] : []), ...(Array.isArray(q.figureRefs) ? q.figureRefs : [])]);
    const effectiveRefs = new Set([...declared, ...textFigs]);
    if (mode === 'ppl' || mode === 'ir' || mode === 'cpl') {
      const disk = figuresOnDisk[mode];
      for (const n of effectiveRefs) {
        if (!disk.has(n)) warnings.push(tag + ': figure ' + n + ' image missing (shown as supplement notice in UI)');
      }
    }
    const stem = q.text.trim().toLowerCase();
    if (stems.has(stem)) {
      const other = stems.get(stem);
      warnings.push(tag + ': duplicate stem with ' + other);
    } else stems.set(stem, q.id);
  }
  console.log(mode + ': ' + arr.length + ' questions, ' + errors.filter(e => e.startsWith(mode + ' ')).length + ' errors');
}

const uniqErrors = [...new Set(errors)];
if (warnings.length) console.log('\nWarnings (' + warnings.length + '):\n  ' + warnings.slice(0, 20).join('\n  ') + (warnings.length > 20 ? '\n  ...' : ''));
if (uniqErrors.length) {
  console.error('\nValidation FAILED (' + uniqErrors.length + ' errors):\n  ' + uniqErrors.join('\n  '));
  process.exit(1);
}
console.log('\nFAA question bank validation passed.');
