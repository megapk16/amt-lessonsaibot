import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCorpora, getWeekSheets } from '../src/cache.js';
import { findCorpus, findWeek } from '../src/resolve.js';
import { renderScheduleImage } from '../src/render-image.js';
import { renderScheduleText, formatWeekRange } from '../src/render-text.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(ROOT, 'examples');
fs.mkdirSync(outDir, { recursive: true });

const corpora = await getCorpora(true);

async function make(corpusId, weekStart, weekEnd, group, slug) {
  const corpus = findCorpus(corpora, corpusId);
  const week = findWeek(corpus, weekStart, weekEnd);
  if (!week) throw new Error(`неделя ${weekStart}..${weekEnd} не найдена`);
  const sheets = await getWeekSheets(week, true);
  const schedule = sheets.find((s) => s.group === group);
  if (!schedule) throw new Error(`группа ${group} не найдена`);
  const meta = {
    corpusTitle: corpus.title,
    weekStart: week.start,
    weekEnd: week.end,
    weekLabel: week.label,
    weekRange: formatWeekRange(week.start, week.end),
  };
  const png = renderScheduleImage(schedule, meta);
  fs.writeFileSync(path.join(outDir, `${slug}.png`), png);
  fs.writeFileSync(
    path.join(outDir, `${slug}.txt`),
    renderScheduleText(schedule, meta).replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, (m) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>' }[m] || m)),
    'utf8',
  );
  const lessons = schedule.days.reduce((n, d) => n + (d.lessons || []).length, 0);
  console.log(`${slug}: ${png.length} байт, ${lessons} занятий`);
}

await make('main', '2026-12-14', '2026-12-19', '208 ИСП', '208-isp-14-12-19-12');
await make('first', '2026-09-07', '2026-09-12', '101 МСР-П', '101-msr-p-07-09-12-09');
await make('main', '2026-12-14', '2026-12-19', '301 ТД', '301-td-14-12-19-12');
console.log('Готово:', outDir);
