import ExcelJS from 'exceljs';
import { WEEKDAYS } from './constants.js';
import { bellGridFor } from './bells.js';

function collapseSpaces(s) {
  return String(s).replace(/[ \t\r\n]+/g, ' ').trim();
}

function joinLines(s) {
  return String(s)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function cellText(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'string') return joinLines(value);
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) return joinLines(value.richText.map((r) => r.text).join(''));
    if (value.text != null) return joinLines(String(value.text));
    if (value.result != null) return joinLines(String(value.result));
    if (value.formula) return '';
  }
  return joinLines(String(value));
}

const PERSON_RE = /^[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\s+[А-ЯЁ]\.\s*(?:[А-ЯЁ]\.?)?$/;

export function isPersonName(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s || /^ОБЕД/i.test(s)) return false;
  const parts = s.split(/\s*[\/|]\s*/).filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((p) => PERSON_RE.test(p.trim()));
}

export function normalizeTime(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const m = /(\d{1,2}:\d{2})\s*[-–—]?\s*(\d{1,2}:\d{2})/.exec(s);
  if (m) return `${m[1]}–${m[2]}`;
  return s.replace(/\s*[-–—]\s*/g, '–');
}

export function normalizeLunch(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const m = /^ОБЕД\s*[\/|]?\s*(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/i.exec(s);
  if (m) return `ОБЕД ${m[1]}–${m[2]}`;
  return s.replace(/^ОБЕД\s*[\/|]?\s*/i, 'ОБЕД ').trim();
}

const DOW_INDEX = {
  Понедельник: 0,
  Вторник: 1,
  Среда: 2,
  Четверг: 3,
  Пятница: 4,
  Суббота: 5,
  Воскресенье: 6,
};

function colNumber(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseRange(ref) {
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  return { c1: colNumber(m[1]), r1: Number(m[2]), c2: colNumber(m[3]), r2: Number(m[4]) };
}

function serialToIso(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial) || serial < 20000 || serial > 80000) return null;
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString().slice(0, 10);
}

function toIsoDate(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') return serialToIso(value);
  if (typeof value === 'object' && value.result != null) return toIsoDate(value.result);
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const ru = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s.trim());
  if (ru) return `${ru[3]}-${ru[2].padStart(2, '0')}-${ru[1].padStart(2, '0')}`;
  return null;
}

function bellPairForRow(dayName, row, bellRows) {
  // bellRows — массив { pair, r1, r2 } для конкретного дня
  const hit = bellRows.find((b) => row >= b.r1 && row <= b.r2);
  return hit ? hit.pair : null;
}

/**
 * Определяет номер пары по времени из столбца «Время» и сетке звонков дня.
 * Нужно, когда в столбце «Пара» номер не указан (в таблицах техникума так бывает
 * у 2 пары понедельника, которая стоит после «ОБЕД»).
 */
function pairFromTimes(grid, texts) {
  const rows = (grid && grid.rows) || [];
  for (const text of texts || []) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s || /^ОБЕД/i.test(s)) continue;
    const m = /(\d{1,2}:\d{2})\s*[-–—]?\s*(\d{1,2}:\d{2})/.exec(s);
    if (!m) continue;
    const range = `${m[1]}–${m[2]}`;
    const hit = rows.find((row) => row.pair > 0 && (row.times || []).some((t) => normalizeTime(t) === range));
    if (hit) return hit.pair;
  }
  return null;
}

/**
 * Разбирает один лист (одна группа) в структуру расписания.
 * @param ws лист ExcelJS
 * @param options.weekStart ISO-дата понедельника недели (для исправления опечаток в датах)
 */
export function parseSheet(ws, options = {}) {
  const maxCol = Math.min(Math.max(ws.columnCount || 0, 31), 40);
  const maxRow = Math.min(ws.rowCount || 0, 80);

  const getText = (r, c) => cellText(ws.getCell(r, c).value);
  const getRaw = (r, c) => ws.getCell(r, c).value;

  // 1. Ищем строку-шапку с днями недели
  let headerRow = 0;
  for (let r = 1; r <= Math.min(maxRow, 40); r++) {
    let found = false;
    for (let c = 1; c <= maxCol; c++) {
      if (WEEKDAYS.includes(getText(r, c))) { found = true; break; }
    }
    if (found) { headerRow = r; break; }
  }
  if (!headerRow) return null;

  const merges = (ws.model && ws.model.merges ? ws.model.merges : [])
    .map((ref) => ({ ref, ...(parseRange(ref) || {}) }))
    .filter((m) => m.c1);

  // Значение в ячейку попадает из её левой верхней ячейки (объединённой, если есть).
  // Для "Время" приоритетнее объединение, начинающееся в самом столбце времени:
  // иначе ячейка времени, поглощённая объединением "ФИО преподавателя", теряла бы время.
  const anchorFor = (r, c, preferStartCol = false) => {
    let best = null;
    for (const m of merges) {
      if (m.r1 <= r && m.r2 >= r && m.c1 <= c && m.c2 >= c) {
        const better = !best
          || (preferStartCol && m.c1 === c && best.c1 !== c)
          || ((!(preferStartCol && best.c1 === c) || m.c1 === c) && (m.r1 < best.r1 || (m.r1 === best.r1 && m.c1 < best.c1)));
        if (better) best = m;
      }
    }
    return best ? { r: best.r1, c: best.c1, r2: best.r2 } : { r, c, r2: r };
  };

  const valueAt = (r, c) => {
    const a = anchorFor(r, c);
    return getText(a.r, a.c);
  };

  // 2. Определяем блоки дней
  const dayStarts = [];
  for (let c = 1; c <= maxCol; c++) {
    const t = getText(headerRow, c);
    if (WEEKDAYS.includes(t)) {
      const prev = c > 1 ? getText(headerRow, c - 1) : '';
      if (prev !== t) dayStarts.push({ name: t, col: c });
    }
  }
  if (dayStarts.length === 0) return null;

  const days = [];
  for (let i = 0; i < dayStarts.length; i++) {
    const { name, col: dayStart } = dayStarts[i];
    const nextStart = i + 1 < dayStarts.length ? dayStarts[i + 1].col : maxCol + 1;

    let roomCol = null;
    for (let c = dayStart; c < nextStart; c++) {
      if (getText(headerRow, c) === 'Каб.') { roomCol = c; break; }
    }
    const blockEnd = roomCol || nextStart - 1;

    let timeCol = null;
    let pairCol = null;
    if (dayStart - 1 >= 1) {
      const left1 = getText(headerRow, dayStart - 1);
      if (left1 === 'Время') {
        timeCol = dayStart - 1;
        if (dayStart - 2 >= 1 && getText(headerRow, dayStart - 2) === 'Пара') pairCol = dayStart - 2;
      } else if (left1 === 'Пара') {
        pairCol = dayStart - 1;
      }
    }

    // дата дня из строки над шапкой (учитывая объединения)
    let date = null;
    const dateRow = headerRow - 1;
    const overlapping = merges.find((m) => m.r1 <= dateRow && m.r2 >= dateRow && m.c1 <= blockEnd && m.c2 >= dayStart);
    if (overlapping) date = toIsoDate(getRaw(overlapping.r1, overlapping.c1));
    if (!date) date = toIsoDate(getRaw(dateRow, dayStart));

    days.push({ name, dayStart, blockEnd, roomCol, timeCol, pairCol, date, entries: [] });
  }

  // 2.5. Проверяем даты: опечатки («03.12» вместо «30.12») и листы за другие семестры
  const weekStartMs = options.weekStart ? new Date(`${options.weekStart}T00:00:00Z`).getTime() : null;
  const weekEndMs = options.weekEnd ? new Date(`${options.weekEnd}T00:00:00Z`).getTime() : weekStartMs;
  const rawDates = days.map((d) => d.date);
  const rawInsideWeek = rawDates.some((d) => {
    if (!d) return false;
    const t = new Date(`${d}T00:00:00Z`).getTime();
    return t >= weekStartMs - 2 * 86400000 && t <= (Number.isFinite(weekEndMs) ? weekEndMs : weekStartMs) + 2 * 86400000;
  });
  const sheetFromOtherPeriod = weekStartMs != null && rawDates.some(Boolean) && !rawInsideWeek;
  if (weekStartMs != null && !sheetFromOtherPeriod) {
    for (const day of days) {
      const t = day.date ? new Date(`${day.date}T00:00:00Z`).getTime() : NaN;
      const inWeek = Number.isFinite(t)
        && t >= weekStartMs - 2 * 86400000
        && t <= (Number.isFinite(weekEndMs) ? weekEndMs : weekStartMs) + 2 * 86400000;
      if (!inWeek) day.date = null;
    }
  }
  let mondayMs = weekStartMs;
  if (mondayMs == null) {
    const known = days.find((d) => d.date);
    if (known) {
      const t = new Date(`${known.date}T00:00:00Z`).getTime();
      mondayMs = t - DOW_INDEX[known.name] * 86400000;
    }
  }
  if (mondayMs != null && weekStartMs != null && !sheetFromOtherPeriod) {
    for (const day of days) {
      const offset = DOW_INDEX[day.name];
      if (offset === undefined) continue;
      const computed = new Date(mondayMs + offset * 86400000).toISOString().slice(0, 10);
      if (!day.date || day.date !== computed) day.date = computed;
    }
  }

  const groupName = String(ws.name || '').trim();

  // 2.8. Карта «строка → номер пары» по колонке «Пара» будних дней (Вт–Пт, обычно H).
  // У среды–пятницы в таблице техникума нет своей колонки «Пара», но строки общие:
  // номер пары определяется тем, в какой диапазон строк попадает занятие.
  const weekdayRef = days.find((d) => d.pairCol && !/понедельник|суббот/i.test(d.name));
  const rowPairMap = new Map();
  if (weekdayRef) {
    let curPair = null;
    const scanLimit = Math.min(ws.rowCount || headerRow + 60, headerRow + 60);
    for (let r = headerRow + 3; r <= scanLimit; r++) {
      const a = anchorFor(r, weekdayRef.pairCol);
      if (a.r === r) {
        const t = getText(a.r, a.c);
        if (/^\d+$/.test(t)) curPair = Number(t);
      }
      if (curPair != null) rowPairMap.set(r, curPair);
    }
  }

  // 3. Читаем строки с занятиями: собираем блоки (предмет + каб. + преподаватель)
  const dataStart = headerRow + 3;
  const dataLimit = Math.min(ws.rowCount || dataStart + 40, dataStart + 45);

  for (const day of days) {
    let lastSeenLine = null;
    let emptyStreak = 0;
    let lastBlock = null;
    const blocks = [];
    const dayGrid = bellGridFor(groupName, day.name);
    const useWeekdayRowGrid = !day.pairCol && !/понедельник|суббот/i.test(day.name);
    for (let r = dataStart; r <= dataLimit; r++) {
      const rawSubject = valueAt(r, day.dayStart);

      if (!rawSubject) {
        if (lastSeenLine === null) emptyStreak += 1; else emptyStreak = 0;
        if (emptyStreak >= 6 && blocks.length > 0) break;
        continue;
      }
      emptyStreak = 0;

      // одно и то же значение тянется на несколько строк объединённой ячейки
      const lineKey = `${anchorFor(r, day.dayStart).r}:${rawSubject}`;
      if (lineKey === lastSeenLine) continue;
      lastSeenLine = lineKey;

      if (/^ОБЕД/i.test(rawSubject)) {
        lastBlock = null;
        continue;
      }

      if (isPersonName(rawSubject)) {
        // ФИО преподавателя стоит либо сразу под предметом, либо на строке ниже
        // (в т.ч. через строку «ОБЕД») — привязываем к последнему занятию дня.
        const lastLesson = [...blocks].reverse().find((x) => x.type === 'lesson');
        if (lastLesson) {
          lastLesson.teacher = lastLesson.teacher ? `${lastLesson.teacher}; ${rawSubject}` : rawSubject;
        }
        continue;
      }

      const pairRaw = day.pairCol ? valueAt(r, day.pairCol) : '';
      const roomRaw = day.roomCol ? valueAt(r, day.roomCol) : '';
      const pairText = /^\d+$/.test(pairRaw) ? pairRaw : (/^-$/.test(pairRaw) ? '-' : '');
      const anchor = anchorFor(r, day.dayStart);
      const timeTexts = [];
      if (day.timeCol) {
        const lastRow = Math.min(Math.max(anchor.r2, r), dataLimit);
        for (let rr = Math.min(anchor.r, r); rr <= lastRow; rr++) {
          const t = valueAt(rr, day.timeCol);
          if (t && !/^ОБЕД/i.test(t) && /\d{1,2}:\d{2}/.test(t) && !timeTexts.includes(t)) timeTexts.push(t);
        }
      }
      blocks.push({
        type: 'lesson',
        rawPair: pairText,
        row: anchor.r,
        timeTexts,
        subject: rawSubject,
        room: roomRaw.replace(/\s+/g, ''),
        teacher: '',
        sourceRow: r,
      });
      lastBlock = blocks[blocks.length - 1];
    }

    // 3.1. Номера пар: берём из колонки «Пара» (понедельник — B, будни — H, суббота — своя),
    // если она есть; если пусто/нет — для среды–пятницы берём номер по строке из общей сетки
    // будних дней (колонка H), иначе по времени из колонки «Время» и сетке звонков дня.
    // В крайнем случае нумеруем подряд. Служебные строки «-» (Линейка, Час куратора) — pair = 0.
    let seq = 0;
    const prep = [];
    const byPair = new Map();
    for (const b of blocks) {
      let pair;
      if (b.rawPair === '-') {
        pair = 0;
      } else if (/^\d+$/.test(b.rawPair) && Number(b.rawPair) > seq) {
        pair = Number(b.rawPair);
      } else if (useWeekdayRowGrid && rowPairMap.has(b.row)) {
        pair = rowPairMap.get(b.row);
      } else {
        const byTime = pairFromTimes(dayGrid, b.timeTexts);
        pair = byTime != null ? byTime : seq + 1;
      }
      if (pair > 0) seq = Math.max(seq, pair);

      if (pair === 0) {
        const subst = b.subject.replace(/\s+/g, ' ').trim();
        prep.push({ label: subst, room: b.room, teacher: b.teacher });
        continue;
      }

      const cur = byPair.get(pair);
      if (!cur) {
        byPair.set(pair, { pair, subject: b.subject, room: b.room, teacher: b.teacher });
      } else {
        if (cur.subject !== b.subject && !cur.subject.split(' / ').includes(b.subject)) {
          cur.subject += ' / ' + b.subject;
        }
        const rooms = cur.room ? cur.room.split('/') : [];
        if (b.room && !rooms.includes(b.room)) cur.room = cur.room ? `${cur.room}/${b.room}` : b.room;
        const teachers = cur.teacher ? cur.teacher.split('; ') : [];
        if (b.teacher && !teachers.includes(b.teacher)) cur.teacher = cur.teacher ? `${cur.teacher}; ${b.teacher}` : b.teacher;
      }
    }

    // У «Часа куратора» преподаватель не указан в предмете — у него ФИО после блока;
    // сдвигаем: если у prep нет teacher, но следующий блок-персона уже ушёл в lastLesson...
    // (в этих таблицах «Линейка»/«Час куратора» стоят перед первым занятием, ФИО после них
    // относится к «Часу куратора»)

    day.prep = prep;
    day.lessons = [...byPair.values()].sort((a, b) => a.pair - b.pair);
    day.entries = day.lessons; // совместимость
    delete day.pairCol;
    delete day.timeCol;
    delete day.roomCol;
    delete day.blockEnd;
    delete day.dayStart;
  }

  const title = getText(3, 1);
  const specialty = getText(4, 1);

  return {
    group: groupName,
    title,
    specialty,
    headerRow,
    fromOtherPeriod: sheetFromOtherPeriod,
    days: days.map((d) => ({
      name: d.name,
      date: d.date,
      prep: d.prep || [],
      lessons: d.lessons || [],
    })),
  };
}

export async function parseWorkbookBuffer(buffer, options = {}) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = [];
  for (const ws of wb.worksheets) {
    try {
      const parsed = parseSheet(ws, options);
      if (parsed) sheets.push(parsed);
    } catch (err) {
      sheets.push({ group: String(ws.name || '').trim(), error: String(err && err.message ? err.message : err), days: [] });
    }
  }
  return { sheets };
}

/** Оставляет только листы, относящиеся к выбранной неделе (YYYY-MM-DD). */
export function filterSheetsForWeek(sheets, weekStart, weekEnd) {
  const ws = weekStart ? new Date(`${weekStart}T00:00:00Z`).getTime() : null;
  const we = weekEnd ? new Date(`${weekEnd}T00:00:00Z`).getTime() : null;
  const end = we != null ? we : ws;
  return sheets.filter((sheet) => {
    if (!sheet.days || sheet.days.length === 0) return false;
    if (sheet.fromOtherPeriod) return false;
    const dates = sheet.days.map((d) => d.date).filter(Boolean);
    if (dates.length === 0) return false;
    if (ws == null) return true;
    const limitEnd = end != null ? end : ws + 6 * 86400000;
    return dates.some((d) => {
      const t = new Date(`${d}T00:00:00Z`).getTime();
      return t >= ws - 3 * 86400000 && t <= limitEnd + 3 * 86400000;
    });
  });
}
