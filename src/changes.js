import fs from 'node:fs';
import path from 'node:path';
import { SNAPSHOTS_DIR, ensureDirs } from './config.js';
import { SNAPSHOT_TIMEZONE, SNAPSHOT_HOUR, SNAPSHOT_KEEP_DAYS } from './constants.js';
import { getCorpora, getWeekSheets } from './cache.js';
import { getSubscribers } from './users.js';
import { escapeHtml, roomLabel, formatDayDate, formatWeekRange } from './render-text.js';

/** Локальное время Екатеринбурга для отметки времени (UTC +5). */
export function zonedClock(ms = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: SNAPSHOT_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(
    fmt
      .formatToParts(new Date(ms))
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function normalizeLesson(l) {
  return {
    pair: l.pair,
    subject: String(l.subject || '').replace(/\s+/g, ' ').trim(),
    room: String(l.room || '').replace(/\s+/g, '').trim(),
    teacher: String(l.teacher || '').replace(/\s+/g, ' ').trim(),
  };
}

/** Сжимает расписание группы до пар (без Линейки/Часа куратора) для снимка. */
export function groupToSnapshot(sheet) {
  return {
    group: sheet.group,
    days: (sheet.days || []).map((d) => ({
      name: d.name,
      date: d.date || null,
      lessons: (d.lessons || [])
        .filter((l) => l.pair > 0)
        .map(normalizeLesson)
        .sort((a, b) => a.pair - b.pair),
    })),
  };
}

export function snapshotFile(date) {
  return path.join(SNAPSHOTS_DIR, `${date}.json`);
}

export function loadSnapshot(date) {
  try {
    return JSON.parse(fs.readFileSync(snapshotFile(date), 'utf8'));
  } catch {
    return null;
  }
}

export function listSnapshotDates() {
  try {
    return fs
      .readdirSync(SNAPSHOTS_DIR)
      .map((name) => /^(\d{4}-\d{2}-\d{2})\.json$/.exec(name))
      .filter(Boolean)
      .map((m) => m[1])
      .sort();
  } catch {
    return [];
  }
}

function pruneSnapshots() {
  const dates = listSnapshotDates();
  for (const d of dates.slice(0, Math.max(0, dates.length - SNAPSHOT_KEEP_DAYS))) {
    try {
      fs.unlinkSync(snapshotFile(d));
    } catch {
      // ignore
    }
  }
}

export function saveSnapshot(snapshot) {
  ensureDirs();
  fs.writeFileSync(snapshotFile(snapshot.date), JSON.stringify(snapshot), 'utf8');
  pruneSnapshots();
  return snapshot;
}

export function previousSnapshotDate(beforeDate) {
  const dates = listSnapshotDates().filter((d) => d < beforeDate);
  return dates.length ? dates[dates.length - 1] : null;
}

/** Скачивает расписание текущей недели обоих корпусов и сохраняет снимок в памяти. */
export async function takeScheduleSnapshot(date, { corpora } = {}) {
  const list = corpora || (await getCorpora(true));
  const snapshot = {
    date,
    createdAt: new Date().toISOString(),
    notifiedAt: null,
    corpora: [],
  };
  for (const corpus of list) {
    const week = (corpus.weeks || []).find((w) => w.start <= date && date <= w.end);
    if (!week) continue;
    const sheets = await getWeekSheets(week, true);
    const groups = sheets.filter((s) => s.group && !s.error).map(groupToSnapshot);
    snapshot.corpora.push({
      id: corpus.id,
      title: corpus.title,
      week: { start: week.start, end: week.end, label: week.label || '' },
      groups,
    });
  }
  return snapshot;
}

function lessonBrief(l) {
  return [l.subject, roomLabel(l.room), l.teacher].filter(Boolean).join(' · ');
}

function changedFields(before, after) {
  const parts = [];
  if (before.room !== after.room) {
    parts.push(`кабинет: ${roomLabel(before.room) || 'не указан'} → ${roomLabel(after.room) || 'не указан'}`);
  }
  if (before.teacher !== after.teacher) {
    parts.push(`преподаватель: ${before.teacher || 'не указан'} → ${after.teacher || 'не указан'}`);
  }
  return parts;
}

function diffDayLessons(prevLessons, nextLessons) {
  const prevMap = new Map(prevLessons.map((l) => [l.pair, l]));
  const nextMap = new Map(nextLessons.map((l) => [l.pair, l]));
  const pairs = [...new Set([...prevMap.keys(), ...nextMap.keys()])].sort((a, b) => a - b);

  const items = [];
  const removed = [];
  const added = [];

  for (const pair of pairs) {
    const p = prevMap.get(pair);
    const n = nextMap.get(pair);
    if (!p && n) added.push({ pair, lesson: n });
    else if (p && !n) removed.push({ pair, lesson: p });
    else if (p && n) {
      if (p.subject !== n.subject) {
        items.push({ type: 'changed', pair, before: p, after: n });
      } else if (p.room !== n.room || p.teacher !== n.teacher) {
        items.push({ type: 'changed', pair, before: p, after: n, fields: changedFields(p, n) });
      }
    }
  }

  // Перенос той же пары (предмет/кабинет/преподаватель совпадают) на другое место
  const usedRemoved = new Set();
  const usedAdded = new Set();
  for (let i = 0; i < removed.length; i++) {
    const r = removed[i];
    const idx = added.findIndex(
      (a, j) =>
        !usedAdded.has(j) &&
        a.lesson.subject === r.lesson.subject &&
        a.lesson.teacher === r.lesson.teacher &&
        a.lesson.room === r.lesson.room,
    );
    if (idx >= 0) {
      usedAdded.add(idx);
      usedRemoved.add(i);
      items.push({ type: 'moved', fromPair: r.pair, toPair: added[idx].pair, lesson: added[idx].lesson });
    }
  }
  removed.forEach((r, i) => {
    if (!usedRemoved.has(i)) items.push({ type: 'removed', pair: r.pair, lesson: r.lesson });
  });
  added.forEach((a, i) => {
    if (!usedAdded.has(i)) items.push({ type: 'added', pair: a.pair, lesson: a.lesson });
  });

  items.sort((a, b) => {
    const pa = a.type === 'moved' ? a.toPair : a.pair;
    const pb = b.type === 'moved' ? b.toPair : b.pair;
    return pa - pb;
  });
  return items;
}

function dayKey(d) {
  return d.date || d.name;
}

function diffGroupDays(prevGroup, nextGroup, fromDate) {
  const prevByKey = new Map(
    (prevGroup.days || []).filter((d) => d.date && d.date >= fromDate).map((d) => [dayKey(d), d]),
  );
  const nextByKey = new Map(
    (nextGroup.days || []).filter((d) => d.date && d.date >= fromDate).map((d) => [dayKey(d), d]),
  );
  const keys = [...new Set([...prevByKey.keys(), ...nextByKey.keys()])];
  const out = [];
  for (const key of keys) {
    const pd = prevByKey.get(key);
    const nd = nextByKey.get(key);
    const prevLessons = ((pd && pd.lessons) || []).filter((l) => l.pair > 0);
    const nextLessons = ((nd && nd.lessons) || []).filter((l) => l.pair > 0);
    const items = diffDayLessons(prevLessons, nextLessons);
    if (items.length) {
      out.push({
        date: (nd && nd.date) || (pd && pd.date) || null,
        name: (nd && nd.name) || (pd && pd.name) || '',
        items,
      });
    }
  }
  out.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  return out;
}

/**
 * Сравнивает два снимка и возвращает Map:
 * ключ "corpusId|group" → { corpusId, corpusTitle, group, week, days: [{ date, name, items }] }.
 * Учитываются только дни начиная с fromDate (сегодняшний день по Екатеринбургу).
 */
export function diffSnapshots(prev, next, fromDate) {
  const result = new Map();
  if (!prev || !next) return result;
  const prevCorpora = new Map((prev.corpora || []).map((c) => [c.id, c]));
  for (const nc of next.corpora || []) {
    const pc = prevCorpora.get(nc.id);
    if (!pc) continue;
    // Новая неделя — это не «изменение»: сравниваем только в пределах одной недели.
    if (!pc.week || !nc.week || pc.week.start !== nc.week.start) continue;
    const prevGroups = new Map((pc.groups || []).map((g) => [g.group, g]));
    for (const ng of nc.groups || []) {
      const pg = prevGroups.get(ng.group);
      if (!pg) continue;
      const days = diffGroupDays(pg, ng, fromDate);
      if (days.length) {
        result.set(`${nc.id}|${ng.group}`, {
          corpusId: nc.id,
          corpusTitle: nc.title,
          group: ng.group,
          week: nc.week,
          days,
        });
      }
    }
  }
  return result;
}

function formatItem(it) {
  if (it.type === 'added') {
    return `  • <b>${it.pair} пара</b> — добавлена: ${escapeHtml(lessonBrief(it.lesson))}`;
  }
  if (it.type === 'removed') {
    return `  • <b>${it.pair} пара</b> — отменена: ${escapeHtml(lessonBrief(it.lesson))}`;
  }
  if (it.type === 'moved') {
    return `  • <b>${it.fromPair} пара → ${it.toPair} пара</b> — перенесена: ${escapeHtml(lessonBrief(it.lesson))}`;
  }
  if (it.type === 'changed') {
    if (it.before.subject !== it.after.subject) {
      const rest = changedFields(it.before, it.after);
      const suffix = rest.length ? ` (${escapeHtml(rest.join('; '))})` : '';
      return `  • <b>${it.pair} пара</b> — замена: ${escapeHtml(it.before.subject)} → ${escapeHtml(it.after.subject)}${suffix}`;
    }
    return `  • <b>${it.pair} пара</b> — ${escapeHtml(it.after.subject)} (${escapeHtml((it.fields || []).join('; '))})`;
  }
  return '';
}

/** HTML-сообщение для Telegram об изменениях в расписании одной группы. */
export function formatChangesMessage(change) {
  const lines = [];
  lines.push('🔔 <b>Изменения в расписании</b>');
  const head = [change.corpusTitle, change.week ? formatWeekRange(change.week.start, change.week.end) : '']
    .filter(Boolean)
    .join(' · ');
  lines.push(`<b>${escapeHtml(change.group)}</b>${head ? ` · ${escapeHtml(head)}` : ''}`);
  lines.push('');
  for (const day of change.days) {
    const title = [day.name, day.date ? formatDayDate(day.date, 'short') : ''].filter(Boolean).join(', ');
    lines.push(`<b>${escapeHtml(title)}</b>`);
    for (const it of day.items) {
      const line = formatItem(it);
      if (line) lines.push(line);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

/**
 * Утренняя контрольная точка: снимок текущей недели, сравнение с предыдущим снимком
 * и рассылка изменений пользователям, выбравшим группу по умолчанию.
 */
export async function runMorningSnapshot(options = {}) {
  const {
    bot = null,
    now = Date.now(),
    dryRun = false,
    force = false,
    save = !dryRun,
    log = console.log,
  } = options;

  const date = zonedClock(now).date;
  const existing = loadSnapshot(date);
  if (existing && existing.notifiedAt && !force && !dryRun) {
    return { date, skipped: true };
  }

  const snapshot = await takeScheduleSnapshot(date);
  if (snapshot.corpora.length === 0) {
    log(`[snapshot ${date}] текущей недели нет — пропускаю`);
    return { date, empty: true, changes: new Map(), messages: [], subscribers: 0, sent: 0, failed: 0, saved: false };
  }

  const prevDate = previousSnapshotDate(date);
  const prev = prevDate ? loadSnapshot(prevDate) : null;
  const changes = prev ? diffSnapshots(prev, snapshot, date) : new Map();

  if (save) {
    snapshot.notifiedAt = existing && existing.notifiedAt ? existing.notifiedAt : null;
    saveSnapshot(snapshot);
  }

  const subscribers = getSubscribers();
  const messages = [];
  let sent = 0;
  let failed = 0;
  for (const sub of subscribers) {
    const change = changes.get(`${sub.corpus}|${sub.group}`);
    if (!change) continue;
    const html = formatChangesMessage(change);
    messages.push({ id: sub.id, corpus: sub.corpus, group: sub.group, html });
    if (dryRun || !bot) continue;
    try {
      await bot.telegram.sendMessage(sub.id, html, { parse_mode: 'HTML' });
      sent += 1;
    } catch (err) {
      failed += 1;
      log(`[snapshot ${date}] не отправлено ${sub.id}: ${err && err.message ? err.message : err}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  if (save && !dryRun && bot) {
    snapshot.notifiedAt = new Date().toISOString();
    saveSnapshot(snapshot);
  }

  const groups = snapshot.corpora.reduce((n, c) => n + c.groups.length, 0);
  log(
    `[snapshot ${date}] корпусов: ${snapshot.corpora.length}, групп: ${groups}, предыдущий снимок: ${prevDate || 'нет'}, ` +
      `подписчиков: ${subscribers.length}, изменений с уведомлением: ${messages.length}, отправлено: ${sent}, ошибок: ${failed}`,
  );

  return { date, prevDate, snapshot, changes, messages, subscribers: subscribers.length, sent, failed, saved: save };
}

/**
 * Фоновый планировщик: каждый день после SNAPSHOT_HOUR (07:00 Екатеринбург) делает снимок.
 * При ошибке загрузки (сайт недоступен) повторяет попытку через 10 минут.
 * Если бот запущен после 07:00, догоняет пропущенный снимок за сегодня.
 */
export function startMorningScheduler(bot, { log = console.log, intervalMs = 60 * 1000, retryMs = 10 * 60 * 1000 } = {}) {
  let busy = false;
  let doneDate = null;
  let lastAttempt = 0;

  async function tick() {
    if (busy) return;
    const clock = zonedClock();
    if (clock.hour < SNAPSHOT_HOUR) return;
    if (doneDate === clock.date) return;
    const existing = loadSnapshot(clock.date);
    if (existing && existing.notifiedAt) {
      doneDate = clock.date;
      return;
    }
    if (lastAttempt && Date.now() - lastAttempt < retryMs) return;

    busy = true;
    lastAttempt = Date.now();
    try {
      const res = await runMorningSnapshot({ bot, log });
      doneDate = clock.date;
      if (res && res.saved && res.messages && res.sent > 0) {
        log(`[scheduler] уведомления об изменениях отправлены: ${res.sent}`);
      }
    } catch (err) {
      log(`[scheduler] не удалось сделать утренний снимок: ${err && err.message ? err.message : err}; повтор через 10 минут`);
    } finally {
      busy = false;
    }
  }

  const timer = setInterval(tick, intervalMs);
  if (timer.unref) timer.unref();
  tick();
  return () => clearInterval(timer);
}
