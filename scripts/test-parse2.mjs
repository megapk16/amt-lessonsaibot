import fs from 'node:fs';
import { parseWorkbookBuffer } from '../src/schedule.js';
import { bellGridFor, pairTimes, joinTimes } from '../src/bells.js';

const buf = fs.readFileSync(process.argv[2]);
const { sheets } = await parseWorkbookBuffer(buf, { weekStart: process.argv[3] || '2026-12-14', weekEnd: process.argv[4] || '2026-12-19' });
const wanted = process.argv[5] ? sheets.filter((s) => s.group === process.argv[5]) : sheets;
for (const s of wanted) {
  console.log('===', s.group, s.error || '');
  for (const d of s.days) {
    const grid = bellGridFor(s.group, d.name);
    console.log('--', d.name, d.date);
    for (const p of d.prep || []) console.log(`   [до пар] ${p.label} | ${p.room} | ${p.teacher}`);
    for (const l of d.lessons || []) {
      console.log(`   ${l.pair}. ${joinTimes(pairTimes(grid, l.pair) || [])} | ${l.subject} | каб. ${l.room} | ${l.teacher}`);
    }
  }
}
