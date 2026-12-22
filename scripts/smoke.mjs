import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getCorpora, getWeekSheets } from '../src/cache.js';
import { renderScheduleImage } from '../src/render-image.js';
import { renderScheduleText } from '../src/render-text.js';
import { corpusKeyboard, groupsKeyboard, weeksKeyboard } from '../src/keyboards.js';

const outDir = process.argv[2] || path.join(os.tmpdir(), 'gigatool', 'smoke');
fs.mkdirSync(outDir, { recursive: true });

const corpora = await getCorpora(true);
console.log('Корпусов:', corpora.length, corpora.map((c) => `${c.id}:${c.weeks.length}нед`).join(', '));

const main = corpora.find((c) => c.id === 'main');
const first = corpora.find((c) => c.id === 'first');
if (!main || !first) throw new Error('Нужны оба корпуса');

// Проверяем клавиатуры
console.log('corpusKeyboard:', corpusKeyboard(corpora).reply_markup.inline_keyboard.length, 'рядов');
console.log('weeksKeyboard:', weeksKeyboard(main.id, main.weeks).reply_markup.inline_keyboard.length, 'рядов');

// Актуальная неделя главного корпуса (первая в списке)
const week = main.weeks[0];
fs.writeFileSync(path.join(outDir, 'week.json'), JSON.stringify(week, null, 2));
const sheets = await getWeekSheets(week, true);
console.log('Неделя', week.start, week.end, 'листов:', sheets.length, 'группы:', sheets.map((s) => s.group).join(', '));
console.log('groupsKeyboard рядов:', groupsKeyboard(main.id, week, sheets).reply_markup.inline_keyboard.length);

const schedule = sheets.find((s) => s.group === '208 ИСП') || sheets[0];
const meta = { corpusTitle: main.title, weekStart: week.start, weekEnd: week.end, weekLabel: week.label };
const png = renderScheduleImage(schedule, meta);
fs.writeFileSync(path.join(outDir, 'main_208-ISP.png'), png);
const html = renderScheduleText(schedule, meta);
fs.writeFileSync(path.join(outDir, 'main_208-ISP.html'), html);
console.log('Текст:', html.length, 'символов; PNG:', png.length, 'байт');

// Первый корпус (самая свежая неделя)
const fweek = first.weeks[0];
const fsheets = await getWeekSheets(fweek, true);
console.log('Первый корпус', fweek.start, fweek.end, 'листов:', fsheets.length, 'группы:', fsheets.map((s) => s.group).join(', '));
const fschedule = fsheets[0];
const fmeta = { corpusTitle: first.title, weekStart: fweek.start, weekEnd: fweek.end, weekLabel: fweek.label };
const fpng = renderScheduleImage(fschedule, fmeta);
fs.writeFileSync(path.join(outDir, `first_${fschedule.group.replace(/\s+/g, '_')}.png`), fpng);
const fhtml = renderScheduleText(fschedule, fmeta);
fs.writeFileSync(path.join(outDir, `first_${fschedule.group.replace(/\s+/g, '_')}.html`), fhtml);
console.log('Первый корпус: группа', fschedule.group, '; PNG:', fpng.length, 'байт; текст:', fhtml.length, 'символов');
console.log('OK', outDir);
