import { Markup } from 'telegraf';
import { formatWeekRange, shortDay } from './render-text.js';
import { localIsoDate } from './site.js';

export const WEEK_OPTIONS = 8;

const DATE_RE = /^(\d{4}-\d{2}-\d{2})$/;

export function feedbackButton() {
  return Markup.button.callback('💬 Вопросы, отзывы и предложения', 'feedback');
}

export function feedbackPromptKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('‹ Отмена', 'feedback_cancel')],
  ]);
}

export function adminReplyActionsKeyboard(userId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('↩️ Ответить', `fb_reply:${userId}`)],
  ]);
}

export const NAV_LABELS = {
  menu: '📅 Расписание',
  myGroup: '⭐ Моя группа',
  notifications: '🔔 Уведомления',
  feedback: '💬 Вопросы, отзывы и предложения',
  help: '❓ Помощь',
};

/** Постоянная нижняя клавиатура (у строки ввода сообщения). */
export function mainReplyKeyboardMarkup() {
  const rows = [
    [NAV_LABELS.menu, NAV_LABELS.myGroup],
    [NAV_LABELS.notifications, NAV_LABELS.help],
    [NAV_LABELS.feedback],
  ];
  return {
    keyboard: rows.map((row) => row.map((text) => ({ text }))),
    resize_keyboard: true,
    is_persistent: true,
  };
}

export function notificationsKeyboard(corpusId, group) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🔕 Отключить уведомления', `unsub:fmt:${corpusId}:${group}`)],
    [Markup.button.callback('📅 Выбрать другую группу', 'start')],
  ]);
}

export function adminReplyCancelKeyboard(userId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('‹ Отмена', `fb_cancel:${userId}`)],
  ]);
}

export function weekSuffix(weekStart, weekEnd) {
  if (!weekStart) return '';
  return `:${weekStart}:${weekEnd || weekStart}`;
}

export function corpusKeyboard(corpora) {
  const rows = corpora.map((c) => [Markup.button.callback(`${c.title} (${c.weeks.length} нед.)`, `corpus:${c.id}`)]);
  rows.push([feedbackButton()]);
  return Markup.inlineKeyboard(rows);
}

export function groupsKeyboard(corpusId, week, sheets) {
  const groups = sheets.map((s) => s.group).filter(Boolean);
  const suffix = weekSuffix(week.start, week.end);
  const rows = [];
  for (let i = 0; i < groups.length; i += 2) {
    const row = [Markup.button.callback(groups[i], `group:${corpusId}:${groups[i]}${suffix}`)];
    if (groups[i + 1]) row.push(Markup.button.callback(groups[i + 1], `group:${corpusId}:${groups[i + 1]}${suffix}`));
    rows.push(row);
  }
  rows.push([Markup.button.callback('‹ Другая неделя', `corpus:${corpusId}`)]);
  rows.push([feedbackButton()]);
  return Markup.inlineKeyboard(rows);
}

export function weeksKeyboard(corpusId, weeks, todayIso = localIsoDate(new Date())) {
  const rows = weeks.slice(0, WEEK_OPTIONS).map((w) => {
    const current = w.start <= todayIso && todayIso <= w.end;
    const label = formatWeekRange(w.start, w.end) + (current ? ' · текущая' : '');
    return [Markup.button.callback(label, `week:${corpusId}:${w.start}:${w.end}`)];
  });
  rows.push([Markup.button.callback('‹ Назад к корпусам', 'start')]);
  rows.push([feedbackButton()]);
  return Markup.inlineKeyboard(rows);
}

function notifyButton(viewPrefix, corpusId, group, suffix, isDefault) {
  if (isDefault) {
    return Markup.button.callback('🔕 Отключить уведомления', `unsub:${viewPrefix}:${corpusId}:${group}${suffix}`);
  }
  return Markup.button.callback('⭐ Сделать моей группой', `mydef:${viewPrefix}:${corpusId}:${group}${suffix}`);
}

export function formatKeyboard(corpusId, group, weekStart = '', weekEnd = '', isDefault = false) {
  const suffix = weekSuffix(weekStart, weekEnd);
  return Markup.inlineKeyboard([
    [
      Markup.button.callback('📄 Текст', `fmt:text:${corpusId}:${group}${suffix}`),
      Markup.button.callback('🖼 Картинка', `fmt:image:${corpusId}:${group}${suffix}`),
    ],
    [notifyButton('fmt', corpusId, group, suffix, isDefault)],
    [Markup.button.callback('‹ Другая группа', `corpus:${corpusId}`)],
    [feedbackButton()],
  ]);
}

export function resultKeyboard(corpusId, group, format, weekStart = '', weekEnd = '', isDefault = false) {
  const other = format === 'text' ? 'image' : 'text';
  const otherLabel = other === 'text' ? '📄 Текст' : '🖼 Картинка';
  const suffix = weekSuffix(weekStart, weekEnd);
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(otherLabel, `fmt:${other}:${corpusId}:${group}${suffix}`),
      Markup.button.callback('🔁 Другая неделя', `corpus:${corpusId}`),
    ],
    [notifyButton(`res:${format}`, corpusId, group, suffix, isDefault)],
    [Markup.button.callback('🎓 Меню', 'start')],
    [feedbackButton()],
  ]);
}

export function parseNotifyPayload(text) {
  // mydef:fmt:CORPUS:GROUP[:start:end]
  // mydef:res:FORMAT:CORPUS:GROUP[:start:end]
  // unsub:fmt:CORPUS:GROUP[:start:end]
  // unsub:res:FORMAT:CORPUS:GROUP[:start:end]
  const s = String(text || '');
  let m = /^(fmt):([^:]+):(.+?)(?::(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}))?$/.exec(s);
  if (m) {
    return {
      view: 'fmt',
      corpusId: m[2],
      group: m[3],
      format: null,
      weekStart: m[4] || null,
      weekEnd: m[5] || null,
    };
  }
  m = /^res:(text|image):([^:]+):(.+?)(?::(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}))?$/.exec(s);
  if (m) {
    return {
      view: 'res',
      format: m[1],
      corpusId: m[2],
      group: m[3],
      weekStart: m[4] || null,
      weekEnd: m[5] || null,
    };
  }
  return null;
}

export function dayChip(day) {
  return `${shortDay(day.name)} ${day.date ? day.date.slice(8, 10) + '.' + day.date.slice(5, 7) : ''}`.trim();
}

export function loadingKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🎓 Меню', 'start')],
    [feedbackButton()],
  ]);
}

export function parseGroupPayload(text) {
  // group:corpus:GROUP:start:end  → { corpusId, group, weekStart, weekEnd }
  const m = /^([^:]+):(.+?)(?::(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}))?$/.exec(String(text || ''));
  if (!m) return null;
  return {
    corpusId: m[1],
    group: m[2],
    weekStart: m[3] || null,
    weekEnd: m[4] || null,
  };
}

export function parseFmtPayload(text) {
  // text|image:corpus:GROUP[:start:end]
  const m = /^([^:]+):([^:]+):(.+?)(?::(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2}))?$/.exec(String(text || ''));
  if (!m) return null;
  return {
    format: m[1],
    corpusId: m[2],
    group: m[3],
    weekStart: m[4] || null,
    weekEnd: m[5] || null,
  };
}

export { DATE_RE };
