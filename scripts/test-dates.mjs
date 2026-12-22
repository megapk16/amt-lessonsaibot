import fs from 'node:fs';
import { parseWorkbookBuffer, filterSheetsForWeek } from '../src/schedule.js';

const file = process.argv[2];
const weekStart = process.argv[3];
const group = process.argv[4] || '208 ИСП';
const { sheets } = await parseWorkbookBuffer(fs.readFileSync(file), { weekStart, weekEnd: null });
const s = sheets.find((x) => x.group === group) || sheets[0];
console.log('ДАТЫ:', s.days.map((d) => `${d.name}=${d.date}`).join(' | '));
console.log('ФИЛЬТР:', filterSheetsForWeek(sheets, weekStart, weekStart).map((x) => x.group).join(', '));
