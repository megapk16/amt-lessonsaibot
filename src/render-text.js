import { MONTHS_GENITIVE } from './constants.js';
import { bellGridFor, joinTimes, isMonday, isSaturday } from './bells.js';

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const SHORT_DAYS = {
  Понедельник: 'Пн', Вторник: 'Вт', Среда: 'Ср', Четверг: 'Чт',
  Пятница: 'Пт', Суббота: 'Сб', Воскресенье: 'Вс',
};

export function shortDay(name) {
  return SHORT_DAYS[name] || String(name || '').slice(0, 2);
}

export function formatDayDate(iso, style = 'long') {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  if (style === 'short') return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}`;
  return `${d} ${MONTHS_GENITIVE[m - 1]}`;
}

export function formatWeekRange(start, end) {
  if (!start) return '';
  if (!end || end === start) return formatDayDate(start);
  const [ys, ms, ds] = start.split('-').map(Number);
  const [ye, me, de] = end.split('-').map(Number);
  const left = `${ds} ${MONTHS_GENITIVE[ms - 1]}`;
  const right = `${de} ${MONTHS_GENITIVE[me - 1]}`;
  return ys === ye ? `${left} – ${right} ${ye}` : `${left} ${ys} – ${right} ${ye}`;
}

export function roomLabel(room) {
  const r = String(room || '').trim();
  if (!r) return '';
  if (/^[0-9]+(?:\s*[\/\\]\s*[0-9]+)?$/.test(r)) return `каб. ${r.replace(/\s+/g, '')}`;
  return r;
}

export function formatTimeRange(time) {
  return String(time || '').replace(/\s*[-–—]\s*/g, '–');
}

/** Текстовая версия расписания (HTML для Telegram, parse_mode=HTML). */
export function renderScheduleText(schedule, meta = {}) {
  const lines = [];
  lines.push(`📚 <b>${escapeHtml(schedule.group)}</b>`);
  const sub = [meta.corpusTitle, meta.weekRange || ''].filter(Boolean).join(' · ');
  if (sub) lines.push(escapeHtml(sub));
  if (schedule.specialty) {
    lines.push(escapeHtml(schedule.specialty.replace(/^для студентов, обучающихся по специальности\s*/i, '')));
  }
  lines.push('');

  for (const day of schedule.days || []) {
    const grid = bellGridFor(schedule.group, day.name);
    const title = [day.name, day.date ? formatDayDate(day.date, 'short') : ''].filter(Boolean).join(', ');
    lines.push(`<b>${escapeHtml(title)}</b>`);

    const prep = (day.prep || []).filter((p) => p && p.label);
    for (const p of prep) {
      const tail = [roomLabel(p.room), p.teacher].filter(Boolean).join(' · ');
      lines.push(`  • ${escapeHtml(p.label)}${tail ? ` · ${escapeHtml(tail)}` : ''}`);
    }

    const lessons = day.lessons || [];
    if (prep.length === 0 && lessons.length === 0) {
      lines.push('  <i>занятий нет</i>');
      lines.push('');
      continue;
    }
    for (const l of lessons) {
      const row = (grid.rows || []).find((r) => r.pair === l.pair);
      const times = row ? joinTimes(row.times) : '';
      const head = `${l.pair} пара${times ? ` · ${times}` : ''}`;
      const tail = [roomLabel(l.room), l.teacher].filter(Boolean).join(' · ');
      lines.push(`  <b>${escapeHtml(head)}</b>`);
      lines.push(`     ${escapeHtml(l.subject)}${tail ? ` · ${escapeHtml(tail)}` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export { isMonday, isSaturday };
