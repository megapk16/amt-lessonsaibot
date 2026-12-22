import fs from 'node:fs';
import { parseWorkbookBuffer, filterSheetsForWeek } from '../src/schedule.js';
import { renderScheduleImageToFile } from '../src/render-image.js';
import { renderScheduleText } from '../src/render-text.js';

const file = process.argv[2];
const group = process.argv[3] || '208 ИСП';
const weekStart = process.argv[4] || '2026-12-14';
const weekEnd = process.argv[5] || '2026-12-19';
const outPng = process.argv[6] || `${process.env.TEMP}\\gigatool\\schedule_test.png`;
const outTxt = process.argv[7] || `${process.env.TEMP}\\gigatool\\schedule_test.txt`;

const buf = fs.readFileSync(file);
const { sheets } = await parseWorkbookBuffer(buf);
const filtered = filterSheetsForWeek(sheets, weekStart, weekEnd);
const schedule = filtered.find((s) => s.group === group) || filtered[0];
if (!schedule) { console.error('Нет расписания для группы', group); process.exit(1); }
const meta = { corpusTitle: 'Главный корпус', weekStart, weekEnd, weekLabel: 'Расписание недели' };
const png = renderScheduleImageToFile(outPng, schedule, meta);
const text = renderScheduleText(schedule, meta);
fs.writeFileSync(outTxt, text.replace(/<[^>]+>/g, ''), 'utf8');
console.log('PNG', outPng, png.length, 'bytes');
console.log('TEXT', outTxt);
