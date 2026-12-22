import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { SCHOOL_NAME } from './constants.js';
import { bellGridFor, weekdayGridFor, mondayGridFor, pairTimes, joinTimes } from './bells.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONT_DIR = path.join(ROOT, 'assets', 'fonts');
const FONT_FAMILY = 'PT Sans';
let fontsRegistered = false;

function registerFonts() {
  if (fontsRegistered) return;
  try {
    GlobalFonts.registerFromPath(path.join(FONT_DIR, 'PT_Sans-Web-Regular.ttf'), FONT_FAMILY);
    GlobalFonts.registerFromPath(path.join(FONT_DIR, 'PT_Sans-Web-Bold.ttf'), FONT_FAMILY);
    GlobalFonts.registerFromPath(path.join(FONT_DIR, 'PT_Sans-Web-Italic.ttf'), FONT_FAMILY);
  } catch {
    // остаёмся на системном шрифте
  }
  fontsRegistered = true;
}

const FONT = (weight, size) => `${weight || 'normal'} ${size}px "${FONT_FAMILY}", Arial, sans-serif`;

const C = {
  bg: '#ffffff',
  ink: '#12233c',
  muted: '#64748b',
  blue: '#1f4e8c',
  blueSoft: '#e9f1fb',
  blueSoft2: '#f4f8fe',
  border: '#cfdaea',
  borderSoft: '#e6edf6',
  accent: '#c2410c',
  rowAlt: '#fbfcfe',
  breakText: '#8a93a3',
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [''];
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function formatDayDate(dateIso) {
  if (!dateIso) return '';
  const [, m, d] = dateIso.split('-').map(Number);
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
}

function roomLine(room) {
  const r = String(room || '').trim();
  if (!r) return '';
  if (/^[0-9]+(?:\/[0-9]+)?$/.test(r)) return `каб. ${r}`;
  return r;
}

function sameTimes(a, b) {
  return joinTimes(a) === joinTimes(b);
}

/**
 * Рисует светлую картинку расписания.
 * Слева — общий столбец времени (сетка звонков по курсу), справа — дни недели;
 * одна пара — одна строка для всех дней.
 */
export function renderScheduleImage(schedule, meta = {}) {
  registerFonts();

  const days = (schedule.days || []).slice(0, 6);
  const group = schedule.group || '';
  const wdGrid = weekdayGridFor(group);
  const monGrid = mondayGridFor(group);

  const pairs = [];
  for (const day of days) for (const l of day.lessons || []) if (l.pair > 0 && !pairs.includes(l.pair)) pairs.push(l.pair);
  if (pairs.length === 0) for (const r of wdGrid.rows) if (r.pair > 0) pairs.push(r.pair);
  pairs.sort((a, b) => a - b);

  const PAD = 32;
  const WIDTH = 1460;
  const TIME_W = 236;
  const DAY_GAP = 8;
  const dayCount = Math.max(days.length, 1);
  const dayW = Math.floor((WIDTH - PAD * 2 - TIME_W - DAY_GAP * dayCount) / dayCount);

  const measure = createCanvas(10, 10).getContext('2d');

  const subjectFont = FONT('bold', 15);
  const subjLineH = 19;
  const metaFont = FONT('normal', 12.5);
  const metaLineH = 16;
  const cellPadX = 8;
  const cellPadY = 7;
  const innerW = dayW - cellPadX * 2 - 2;

  function measureLessonCell(lesson) {
    if (!lesson) return 0;
    measure.font = subjectFont;
    const subj = wrapText(measure, lesson.subject || '', innerW);
    let h = cellPadY * 2 + subj.length * subjLineH;
    const metaText = [roomLine(lesson.room), lesson.teacher].filter(Boolean).join(' · ');
    measure.font = metaFont;
    const meta = metaText ? wrapText(measure, metaText, innerW) : [];
    if (meta.length) h += 3 + meta.length * metaLineH;
    return Math.max(h, 40);
  }

  // Строки: высота по самому высокому занятию пары среди дней
  const dayPair = new Map();
  const rowHeights = {};
  days.forEach((day, di) => {
    const m = new Map();
    for (const l of day.lessons || []) m.set(l.pair, l);
    dayPair.set(di, m);
  });
  for (const pair of pairs) {
    let h = 44;
    for (let di = 0; di < days.length; di++) h = Math.max(h, measureLessonCell(dayPair.get(di).get(pair)));
    rowHeights[pair] = h;
  }

  // ---- Левая колонка времени: собираем строки для каждой пары ----
  const timeColW = TIME_W - 24;
  function buildTimeLines(pair) {
    const lines = [];
    const row = wdGrid.rows.find((r) => r.pair === pair);
    const nextRow = wdGrid.rows.find((r) => r.pair === pair + 1);
    lines.push({ text: (row && row.label) || `${pair} пара`, font: FONT('bold', 15), color: C.blue, lh: 21 });
    (row && row.times ? row.times : []).forEach((t) => {
      lines.push({ text: t, font: FONT('normal', 13), color: C.ink, lh: 18 });
    });
    if (row && row.breakBetween) {
      lines.push({ text: `перемена ${row.breakBetween}`, font: FONT('italic', 11.5), color: C.breakText, lh: 16 });
    }
    if (nextRow && nextRow.breakBefore) {
      lines.push({ text: `перемена ${nextRow.breakBefore}`, font: FONT('italic', 11.5), color: C.breakText, lh: 16 });
    }
    const monTimes = pairTimes(monGrid, pair);
    if (monTimes && monTimes.length && !sameTimes(monTimes, row && row.times)) {
      measure.font = FONT('normal', 11.5);
      const wrapped = wrapText(measure, `пн: ${joinTimes(monTimes)}`, timeColW);
      wrapped.forEach((t) => lines.push({ text: t, font: FONT('normal', 11.5), color: C.muted, lh: 15 }));
    }
    const satTimes = pairTimes(bellGridFor(group, 'Суббота'), pair);
    if (satTimes && satTimes.length && !sameTimes(satTimes, row && row.times)) {
      measure.font = FONT('normal', 11.5);
      const wrapped = wrapText(measure, `сб: ${joinTimes(satTimes)}`, timeColW);
      wrapped.forEach((t) => lines.push({ text: t, font: FONT('normal', 11.5), color: C.muted, lh: 15 }));
    }
    return lines;
  }
  const timeLines = new Map();
  for (const pair of pairs) {
    const lines = buildTimeLines(pair);
    const h = lines.reduce((n, l) => n + l.lh, 0) + cellPadY * 2;
    timeLines.set(pair, lines);
    rowHeights[pair] = Math.max(rowHeights[pair], h);
  }

  // ---- Подготовительные строки (Линейка, Час куратора) ----
  const prepSpecs = monGrid.rows.filter((r) => r.pair === 0);
  const prepRows = [];
  for (const spec of prepSpecs) {
    measure.font = FONT('normal', 12.5);
    let h = 0;
    const cellLines = new Map();
    days.forEach((day, di) => {
      const p = (day.prep || []).find((x) => x && x.label === spec.label);
      if (!p) return;
      const tail = [roomLine(p.room), p.teacher].filter(Boolean).join(' · ');
      const text = `${p.label}${tail ? ' · ' + tail : ''}`;
      const lines = wrapText(measure, text, dayW - 14);
      cellLines.set(di, lines);
      h = Math.max(h, lines.length * 17 + 10);
    });
    prepRows.push({ spec, cellLines, h: Math.max(h, 24) });
  }

  const headerH = 132;
  const tableTop = PAD + headerH;
  const theadH = 54;
  const prepTotal = prepRows.reduce((n, r) => n + r.h, 0) + (prepRows.length ? 4 : 0);
  const bodyH = 6 + prepTotal + pairs.reduce((n, p) => n + rowHeights[p] + 6, 0) + 4;
  const FOOTER_H = 30;
  const HEIGHT = tableTop + theadH + bodyH + FOOTER_H + PAD;

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.textBaseline = 'top';

  // ---------- Заголовок ----------
  ctx.textAlign = 'left';
  ctx.fillStyle = C.muted;
  ctx.font = FONT('normal', 15);
  ctx.fillText(`${SCHOOL_NAME} · расписание занятий`, PAD, PAD);

  ctx.fillStyle = C.ink;
  ctx.font = FONT('bold', 42);
  ctx.fillText(group, PAD, PAD + 26);

  ctx.textAlign = 'right';
  ctx.fillStyle = C.blue;
  ctx.font = FONT('bold', 24);
  ctx.fillText(meta.weekRange || '', WIDTH - PAD, PAD + 32);
  ctx.fillStyle = C.muted;
  ctx.font = FONT('normal', 15);
  ctx.fillText(meta.corpusTitle || '', WIDTH - PAD, PAD + 64);

  if (schedule.specialty) {
    const spec = schedule.specialty
      .replace(/^для студентов, обучающихся по специальности\s*/i, '')
      .replace(/^для обучающихся по професии\s*/i, '');
    ctx.textAlign = 'left';
    ctx.fillStyle = C.muted;
    ctx.font = FONT('normal', 15);
    ctx.fillText(spec, PAD, PAD + 82);
  }

  // ---------- Шапка таблицы ----------
  const tableX = PAD;
  const tableW = WIDTH - PAD * 2;
  ctx.fillStyle = C.blue;
  roundRect(ctx, tableX, tableTop, tableW, theadH + 14, 12);
  ctx.fill();
  ctx.fillRect(tableX, tableTop + theadH, tableW, 14);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = FONT('bold', 16);
  ctx.fillText('Время', tableX + TIME_W / 2, tableTop + 10);
  ctx.font = FONT('normal', 12.5);
  ctx.fillText('звонки · Вт–Пт', tableX + TIME_W / 2, tableTop + 31);

  days.forEach((day, di) => {
    const x = tableX + TIME_W + di * (dayW + DAY_GAP);
    ctx.fillStyle = '#ffffff';
    ctx.font = FONT('bold', 17);
    ctx.fillText(day.name, x + dayW / 2, tableTop + 15);
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = FONT('normal', 12.5);
    ctx.fillText(day.date ? formatDayDate(day.date) : '', x + dayW / 2, tableTop + 36);
  });

  // ---------- Тело ----------
  const bodyTop = tableTop + theadH;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, tableX, bodyTop, tableW, bodyH + 14, 12);
  ctx.fill();
  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1.5;
  roundRect(ctx, tableX + 0.75, bodyTop + 0.75, tableW - 1.5, bodyH + 14 - 1.5, 11);
  ctx.stroke();

  ctx.fillStyle = C.blueSoft2;
  ctx.fillRect(tableX + 1, bodyTop + 1, TIME_W - 1, bodyH + 12);

  ctx.strokeStyle = C.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(tableX + TIME_W + 0.5, bodyTop);
  ctx.lineTo(tableX + TIME_W + 0.5, bodyTop + bodyH + 12);
  ctx.stroke();
  for (let di = 1; di < days.length; di++) {
    const x = tableX + TIME_W + di * (dayW + DAY_GAP) - DAY_GAP / 2;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, bodyTop + 4);
    ctx.lineTo(x + 0.5, bodyTop + bodyH + 8);
    ctx.stroke();
  }

  let y = bodyTop + 6;

  // --- Линейка / Час куратора ---
  for (const pr of prepRows) {
    const rowH = pr.h;
    ctx.fillStyle = C.rowAlt;
    ctx.fillRect(tableX + TIME_W + 1, y, tableW - TIME_W - 2, rowH);

    // слева: подпись + время
    ctx.textAlign = 'left';
    ctx.fillStyle = C.muted;
    ctx.font = FONT('normal', 12.5);
    ctx.fillText(pr.spec.label, tableX + 12, y + 5);
    ctx.textAlign = 'right';
    ctx.font = FONT('normal', 11.5);
    ctx.fillText(joinTimes(pr.spec.times), tableX + TIME_W - 10, y + 6);

    days.forEach((day, di) => {
      const lines = pr.cellLines.get(di);
      if (!lines) return;
      const x = tableX + TIME_W + di * (dayW + DAY_GAP);
      const cellX = x + 1;
      const cellW = dayW - 2;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, cellX, y + 1, cellW, rowH - 2, 8);
      ctx.fill();
      ctx.strokeStyle = C.borderSoft;
      ctx.lineWidth = 1;
      roundRect(ctx, cellX + 0.5, y + 1.5, cellW - 1, rowH - 3, 8);
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = C.ink;
      ctx.font = FONT('normal', 12.5);
      let ly = y + 5;
      for (const line of lines) {
        ctx.fillText(line, cellX + cellW / 2, ly);
        ly += 17;
      }
    });
    y += rowH;
  }
  if (prepRows.length) y += 4;

  // --- пары ---
  for (const pair of pairs) {
    const rowH = rowHeights[pair];
    if (pair % 2 === 0) {
      ctx.fillStyle = C.rowAlt;
      ctx.fillRect(tableX + TIME_W + 1, y, tableW - TIME_W - 2, rowH);
    }

    // Левая колонка: строки времени
    const lines = timeLines.get(pair);
    let ty = y + cellPadY;
    ctx.textAlign = 'left';
    for (const l of lines) {
      ctx.fillStyle = l.color;
      ctx.font = l.font;
      ctx.fillText(l.text, tableX + 12, ty);
      ty += l.lh;
    }

    // Ячейки дней
    days.forEach((day, di) => {
      const x = tableX + TIME_W + di * (dayW + DAY_GAP);
      const lesson = dayPair.get(di).get(pair);
      if (!lesson) return;

      const cellX = x + 1;
      const cellW = dayW - 2;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, cellX, y + 1, cellW, rowH - 2, 8);
      ctx.fill();
      ctx.strokeStyle = C.borderSoft;
      ctx.lineWidth = 1;
      roundRect(ctx, cellX + 0.5, y + 1.5, cellW - 1, rowH - 3, 8);
      ctx.stroke();

      let ly = y + cellPadY;
      ctx.textAlign = 'left';
      ctx.fillStyle = C.ink;
      ctx.font = subjectFont;
      for (const line of wrapText(ctx, lesson.subject || '', innerW)) {
        ctx.fillText(line, cellX + cellPadX, ly);
        ly += subjLineH;
      }
      const metaText = [roomLine(lesson.room), lesson.teacher].filter(Boolean).join(' · ');
      if (metaText) {
        ctx.fillStyle = C.muted;
        ctx.font = metaFont;
        for (const line of wrapText(ctx, metaText, innerW)) {
          ctx.fillText(line, cellX + cellPadX, ly);
          ly += metaLineH;
        }
      }
    });

    y += rowH + 6;
  }

  // ---------- Подвал ----------
  ctx.textAlign = 'center';
  ctx.fillStyle = C.muted;
  ctx.font = FONT('normal', 12.5);
  ctx.fillText(
    'Время слева — звонки Вт–Пт; внизу мелко: пн и сб (если отличаются). Источник: xn--80awdy.xn--p1ai/raspisanie/',
    WIDTH / 2,
    HEIGHT - PAD - 6,
  );

  return canvas.toBuffer('image/png');
}

export function renderScheduleImageToFile(filePath, schedule, meta) {
  const buf = renderScheduleImage(schedule, meta);
  fs.writeFileSync(filePath, buf);
  return buf;
}
