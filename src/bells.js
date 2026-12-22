/**
 * Расписание звонков ГАПОУ СО «АМТ» (по фото техникума).
 *
 * Три вида сеток:
 *   — понедельник 1–2 курсы и 3–4 курсы (со своими «Линейкой» и «Часом куратора»),
 *   — вторник–пятница для 1–2 и 3–4 курсов,
 *   — суббота (общая для всех).
 */

export const BELL_GRIDS = {
  monday_junior: {
    title: 'Понедельник · 1–2 курсы',
    rows: [
      { pair: 0, label: 'Линейка', times: ['08:20–08:25'] },
      { pair: 0, label: 'Час куратора', times: ['08:30–09:15'] },
      { pair: 1, label: '1 пара', times: ['09:25–10:10', '10:15–11:00'] },
      { pair: 2, label: '2 пара', times: ['11:55–12:40', '12:45–13:30'], breakBefore: '11:00–11:55' },
      { pair: 3, label: '3 пара', times: ['13:40–14:25', '14:30–15:15'] },
      { pair: 4, label: '4 пара', times: ['15:25–16:10', '16:15–17:00'] },
    ],
  },
  monday_senior: {
    title: 'Понедельник · 3–4 курсы',
    rows: [
      { pair: 0, label: 'Линейка', times: ['08:20–08:25'] },
      { pair: 0, label: 'Час куратора', times: ['08:30–09:15'] },
      { pair: 1, label: '1 пара', times: ['09:25–10:10', '10:15–11:00'] },
      { pair: 2, label: '2 пара', times: ['11:10–11:55', '12:45–13:30'], breakBetween: '11:55–12:40' },
      { pair: 3, label: '3 пара', times: ['13:40–14:25', '14:30–15:15'] },
      { pair: 4, label: '4 пара', times: ['15:25–16:10', '16:15–17:00'] },
    ],
  },
  weekday_junior: {
    title: 'Будни · 1–2 курсы',
    rows: [
      { pair: 1, label: '1 пара', times: ['08:30–09:15', '09:20–10:05'] },
      { pair: 2, label: '2 пара', times: ['10:15–11:00', '11:50–12:35'], breakBetween: '11:00–11:50' },
      { pair: 3, label: '3 пара', times: ['12:45–13:30', '13:35–14:20'] },
      { pair: 4, label: '4 пара', times: ['14:30–15:15', '15:20–16:05'] },
      { pair: 5, label: '5 пара', times: ['16:15–17:00', '17:05–17:50'] },
    ],
  },
  weekday_senior: {
    title: 'Будни · 3–4 курсы',
    rows: [
      { pair: 1, label: '1 пара', times: ['08:30–09:15', '09:20–10:05'] },
      { pair: 2, label: '2 пара', times: ['10:15–11:00', '11:05–11:50'] },
      { pair: 3, label: '3 пара', times: ['12:45–13:30', '13:35–14:20'], breakBefore: '11:50–12:45' },
      { pair: 4, label: '4 пара', times: ['14:30–15:15', '15:20–16:05'] },
      { pair: 5, label: '5 пара', times: ['16:15–17:00', '17:05–17:50'] },
    ],
  },
  saturday: {
    title: 'Суббота',
    rows: [
      { pair: 1, label: '1 пара', times: ['08:30–09:50'] },
      { pair: 2, label: '2 пара', times: ['10:00–11:20'] },
      { pair: 3, label: '3 пара', times: ['11:30–12:50'] },
      { pair: 4, label: '4 пара', times: ['13:30–14:50'], breakBefore: '12:50–13:30' },
      { pair: 5, label: '5 пара', times: ['15:00–16:20'] },
    ],
  },
};

export function courseOfGroup(groupName) {
  const m = /^\s*(\d)/.exec(String(groupName || ''));
  return m ? Number(m[1]) : 1;
}

export function isSaturday(dayName) {
  return /суббот/i.test(String(dayName || ''));
}

export function isMonday(dayName) {
  return /понедельник/i.test(String(dayName || ''));
}

/** Сетка звонков для конкретного дня и курса группы. */
export function bellGridFor(groupName, dayName) {
  const senior = courseOfGroup(groupName) >= 3;
  if (isSaturday(dayName)) return BELL_GRIDS.saturday;
  if (isMonday(dayName)) return senior ? BELL_GRIDS.monday_senior : BELL_GRIDS.monday_junior;
  return senior ? BELL_GRIDS.weekday_senior : BELL_GRIDS.weekday_junior;
}

export function weekdayGridFor(groupName) {
  return courseOfGroup(groupName) >= 3 ? BELL_GRIDS.weekday_senior : BELL_GRIDS.weekday_junior;
}

export function mondayGridFor(groupName) {
  return courseOfGroup(groupName) >= 3 ? BELL_GRIDS.monday_senior : BELL_GRIDS.monday_junior;
}

export function pairTimes(grid, pair) {
  const row = (grid && grid.rows ? grid.rows : []).find((r) => r.pair === pair);
  return row ? row.times : null;
}

export function pairRow(grid, pair) {
  return (grid && grid.rows ? grid.rows : []).find((r) => r.pair === pair) || null;
}

export function joinTimes(times) {
  return (times || []).filter(Boolean).join(', ');
}
