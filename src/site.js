import { MOBILE_USER_AGENT, SITE_URL } from './constants.js';

const WEEKDAYS_RE = /Понедельник|Вторник|Среда|Четверг|Пятница|Суббота|Воскресенье/;

export function parseRussianDate(str) {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(str || '');
  if (!m) return null;
  return { d: Number(m[1]), m: Number(m[2]), y: Number(m[3]) };
}

export function toIso(parts) {
  if (!parts) return null;
  return `${parts.y}-${String(parts.m).padStart(2, '0')}-${String(parts.d).padStart(2, '0')}`;
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#8212;|&mdash;/g, '—')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#171;|&laquo;/g, '«')
    .replace(/&#187;|&raquo;/g, '»')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/&#8216;|&lsquo;/g, '‘')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Разбирает страницу /raspisanie/ на список корпусов с неделями.
 * Возвращает [{ id, title, weeks: [{ start, end, label, url, startText }] }]
 */
export function parseSchedulePage(html) {
  const content = String(html);
  const headingRe = /<h2[^>]*class="[^"]*wp-block-heading[^"]*"[^>]*>([\s\S]*?)<\/h2>/gi;

  const sections = [];
  let m;
  while ((m = headingRe.exec(content)) !== null) {
    const title = stripTags(m[1]);
    if (!/корпус/i.test(title)) continue;
    sections.push({ title, start: m.index, bodyStart: headingRe.lastIndex });
  }
  if (sections.length === 0) throw new Error('На странице расписания не найдены разделы корпусов');

  const corpora = sections.map((section, i) => {
    const bodyEnd = i + 1 < sections.length ? sections[i + 1].start : content.length;
    const body = content.slice(section.bodyStart, bodyEnd);
    const linkRe = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const weeks = [];
    let lm;
    while ((lm = linkRe.exec(body)) !== null) {
      const href = decodeEntities(lm[1]);
      if (!/cloud\.mail\.ru\/public\//i.test(href)) continue;
      const label = stripTags(lm[2]);
      const dates = label.match(/\d{1,2}\.\d{1,2}\.\d{4}/g) || [];
      if (dates.length === 0) continue;
      const start = parseRussianDate(dates[0]);
      const end = parseRussianDate(dates[1] || dates[0]);
      weeks.push({
        start: toIso(start),
        end: toIso(end),
        label,
        url: href,
      });
    }
    const isFirst = /перв/i.test(section.title);
    return {
      id: isFirst ? 'first' : 'main',
      title: section.title.replace(/\s*ГАПОУ.*$/i, '').trim(),
      fullTitle: section.title,
      weeks,
    };
  });

  // Недели: сначала текущая (если есть), затем будущие по возрастанию, затем прошедшие от новых к старым
  const todayIso = localIsoDate(new Date());
  for (const corpus of corpora) {
    const isCurrent = (w) => w.start <= todayIso && todayIso <= w.end;
    const current = corpus.weeks.filter(isCurrent);
    const future = corpus.weeks.filter((w) => !isCurrent(w) && w.start > todayIso).sort((a, b) => (a.start < b.start ? -1 : 1));
    const past = corpus.weeks.filter((w) => !isCurrent(w) && w.end < todayIso).sort((a, b) => (a.start < b.start ? 1 : -1));
    corpus.weeks = [...current, ...future, ...past];
  }
  return corpora;
}

export function localIsoDate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function isCurrentWeek(week, todayIso = localIsoDate(new Date())) {
  return week.start <= todayIso && todayIso <= week.end;
}

export async function fetchSchedulePage() {
  const res = await fetch(SITE_URL, {
    headers: { 'User-Agent': MOBILE_USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Сайт техникума ответил кодом ${res.status}`);
  const html = await res.text();
  return parseSchedulePage(html);
}

export { WEEKDAYS_RE };
