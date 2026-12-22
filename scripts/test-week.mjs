import { getCorpora, getWeekSheets } from '../src/cache.js';
import { findCorpus, findWeek } from '../src/resolve.js';
import { renderScheduleImage } from '../src/render-image.js';

const corpora = await getCorpora(true);
const corpus = findCorpus(corpora, 'first');
const week = findWeek(corpus, '2026-09-07', '2026-09-12');
console.log('week:', week && week.label);
const sheets = await getWeekSheets(week, true);
console.log('groups:', sheets.length);
const s = sheets.find((x) => x.group === '101 МСР-П') || sheets[0];
const png = renderScheduleImage(s, { corpusTitle: corpus.title, weekStart: week.start, weekEnd: week.end, weekLabel: week.label });
const out = process.argv[2];
const fs = await import('node:fs');
fs.writeFileSync(out, png);
console.log('png', png.length, out);
