import fs from 'node:fs';
import { parseWorkbookBuffer, filterSheetsForWeek } from '../src/schedule.js';

const file = process.argv[2];
const outFile = process.argv[3];
const group = process.argv[4] || '';
const buf = fs.readFileSync(file);
const { sheets } = await parseWorkbookBuffer(buf);
const filtered = filterSheetsForWeek(sheets, '2026-12-14', '2026-12-19');
const lines = [];
lines.push(`ALL SHEETS: ${sheets.length}`);
for (const s of sheets) {
  const dates = s.days.map((d) => d.date).join(',');
  const lessons = s.days.reduce((n, d) => n + d.entries.filter((e) => e.type === 'lesson').length, 0);
  lines.push(`${s.group} | date:${dates} | lessons:${lessons} | ${s.error || ''}`);
}
lines.push(`FILTERED for week 14-19.12: ${filtered.map((s) => s.group).join(', ')}`);
const pick = filtered.find((s) => s.group === group) || filtered[0];
if (pick) {
  lines.push('');
  lines.push(`=== ${pick.group} | ${pick.specialty}`);
  for (const d of pick.days) {
    lines.push(`-- ${d.name} ${d.date || ''}`);
    for (const e of d.entries) {
      if (e.type === 'lunch') lines.push(`   [${e.text}]`);
      else lines.push(`   ${e.pair}. ${e.time} | ${e.subject} | каб. ${e.room} | ${e.teacher}`);
    }
  }
}
fs.writeFileSync(outFile, lines.join('\n'), 'utf8');
console.log('written', outFile);
