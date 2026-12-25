import { Telegraf } from 'telegraf';
import { ADMIN_IDS, BOT_TOKEN } from './config.js';
import { getCorpora, getWeekSheets } from './cache.js';
import { findCorpus, findWeek } from './resolve.js';
import { getAllUserIds, getAllUsers, getUser, initUsers, registerUser, setUser, storageInfo } from './users.js';
import { broadcastAll } from './broadcast.js';
import { escapeHtml, renderScheduleText, formatWeekRange } from './render-text.js';
import { renderScheduleImage } from './render-image.js';
import { startHealthServer } from './health.js';
import { startMorningScheduler } from './changes.js';
import {
  adminReplyActionsKeyboard,
  adminReplyCancelKeyboard,
  corpusKeyboard,
  feedbackPromptKeyboard,
  formatKeyboard,
  groupsKeyboard,
  loadingKeyboard,
  mainReplyKeyboardMarkup,
  NAV_LABELS,
  notificationsKeyboard,
  parseFmtPayload,
  parseGroupPayload,
  parseNotifyPayload,
  resultKeyboard,
  weeksKeyboard,
} from './keyboards.js';

if (!BOT_TOKEN) {
  console.error('Не задан BOT_TOKEN. Скопируйте .env.example в .env и впишите токен от @BotFather.');
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
const TELEGRAM_TEXT_LIMIT = 3800;

// Пользователи, от которых ждём текст для «Вопросов, отзывов и предложений»: id → время нажатия кнопки.
const pendingFeedback = new Map();
const FEEDBACK_TTL_MS = 60 * 60 * 1000;
const FEEDBACK_TEXT_LIMIT = 3500;
const FEEDBACK_PROMPT =
  '✍️ <b>Вопросы, отзывы и предложения</b>\n\n' +
  'Напишите вопрос, отзыв или предложение одним сообщением — я передам его администратору бота.';

// Администраторы, от которых ждём текст ответа: id админа → { userId, ts }.
const pendingAdminReply = new Map();
const ADMIN_REPLY_TTL_MS = 24 * 60 * 60 * 1000;
// Уведомления админов, на которые можно ответить реплаем: "adminId:messageId" → { userId, ts }.
const feedbackThreads = new Map();
const FEEDBACK_THREAD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function rememberFeedbackThread(adminId, messageId, userId) {
  if (!messageId) return;
  const now = Date.now();
  for (const [key, item] of feedbackThreads) {
    if (now - item.ts > FEEDBACK_THREAD_TTL_MS) feedbackThreads.delete(key);
  }
  feedbackThreads.set(`${adminId}:${messageId}`, { userId, ts: now });
}

// Запоминаем каждого, кто пишет боту или жмёт кнопки: /start, выбор корпуса/недели/группы,
// получение расписания и т.д. — все они попадут в рассылку объявлений.
bot.use(async (ctx, next) => {
  if (ctx.from && !ctx.from.is_bot) await registerUser(ctx.from.id, ctx.from);
  // Любая кнопка или команда отменяет ожидание текста отзыва/ответа.
  if (ctx.from && ctx.from.id) {
    if (ctx.callbackQuery) {
      pendingFeedback.delete(ctx.from.id);
      pendingAdminReply.delete(ctx.from.id);
    } else if (ctx.message && typeof ctx.message.text === 'string' && ctx.message.text.startsWith('/')) {
      pendingFeedback.delete(ctx.from.id);
      pendingAdminReply.delete(ctx.from.id);
    }
  }
  return next();
});

async function editOrReply(ctx, text, extra) {
  try {
    await ctx.editMessageText(text, { parse_mode: 'HTML', ...extra });
  } catch {
    await ctx.reply(text, { parse_mode: 'HTML', ...extra }).catch(() => {});
  }
}

async function answerSafe(ctx, text, extra) {
  try {
    await ctx.answerCbQuery();
  } catch {
    // запрос мог устареть
  }
  await editOrReply(ctx, text, extra);
}

// Параметры ответа с постоянной нижней клавиатурой; inline-клавиатура, если передана, объединяется с ней.
function replyExtra(extra = {}) {
  const inline = extra.reply_markup || {};
  return {
    ...extra,
    reply_markup: { ...mainReplyKeyboardMarkup(), ...inline },
  };
}

async function sendMainMenu(ctx, text) {
  let corpora;
  try {
    corpora = await getCorpora();
  } catch (err) {
    await ctx.reply(`Сайт техникума сейчас недоступен: ${err.message}. Попробуйте позже.`);
    return;
  }
  await ctx.reply(text, replyExtra({ parse_mode: 'HTML', ...corpusKeyboard(corpora) }));
}

async function startFeedback(ctx) {
  pendingFeedback.set(ctx.from.id, Date.now());
  await ctx.reply(FEEDBACK_PROMPT, replyExtra({ parse_mode: 'HTML', ...feedbackPromptKeyboard() }));
}

async function handleMyGroup(ctx) {
  const user = getUser(ctx.from.id);
  if (!user.myCorpus || !user.myGroup) {
    await sendMainMenu(
      ctx,
      '⭐ Своя группа пока не выбрана.\n' +
        'Выберите корпус, неделю и группу, затем нажмите «⭐ Сделать моей группой» — ' +
        'и здесь можно будет открывать её расписание в один клик.',
    );
    return;
  }
  try {
    await ctx.replyWithChatAction('typing').catch(() => {});
    await sendSchedule(ctx, user.myCorpus, user.myGroup, user.format === 'image' ? 'image' : 'text', '', '');
  } catch (err) {
    await ctx.reply(`Не получилось: ${err.message}`, loadingKeyboard());
  }
}

async function handleNotifications(ctx) {
  const user = getUser(ctx.from.id);
  if (!user.myCorpus || !user.myGroup) {
    await sendMainMenu(
      ctx,
      '🔔 Уведомления об изменениях пока не включены.\n' +
        'Выберите корпус, неделю и группу, затем нажмите «⭐ Сделать моей группой» — ' +
        'и бот каждое утро в 7:00 будет присылать изменения в расписании.',
    );
    return;
  }
  let corpusTitle = '';
  try {
    const corpora = await getCorpora();
    const corpus = findCorpus(corpora, user.myCorpus);
    corpusTitle = corpus ? corpus.title : '';
  } catch {
    // без названия корпуса тоже обойдёмся
  }
  const text =
    '🔔 Уведомления об изменениях включены.\n' +
    `Ваша группа: <b>${escapeHtml(user.myGroup)}</b>` +
    (corpusTitle ? ` · ${escapeHtml(corpusTitle)}` : '') + '.\n' +
    'Каждое утро в 7:00 бот присылает изменения в расписании, если они появились.';
  await ctx.reply(text, replyExtra({ parse_mode: 'HTML', ...notificationsKeyboard(user.myCorpus, user.myGroup) }));
}

async function handleFeedback(ctx, rawText) {
  const text = String(rawText || '').trim();
  const user = ctx.from;
  const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  const who = user.username ? `@${escapeHtml(user.username)}` : escapeHtml(fullName || 'без имени');
  const body = text.length > FEEDBACK_TEXT_LIMIT ? `${text.slice(0, FEEDBACK_TEXT_LIMIT)}…` : text;
  const notification =
    '📩 Получено новое уведомление:\n' +
    `«${escapeHtml(body)}»\n\n` +
    `От: <a href="tg://user?id=${escapeHtml(user.id)}">${who}</a> · ID ${escapeHtml(user.id)}`;

  let delivered = 0;
  for (const adminId of ADMIN_IDS) {
    try {
      const sent = await ctx.telegram.sendMessage(adminId, notification, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...adminReplyActionsKeyboard(user.id),
      });
      rememberFeedbackThread(adminId, sent && sent.message_id, user.id);
      delivered += 1;
    } catch (err) {
      console.error(`[feedback] не удалось отправить уведомление админу ${adminId}: ${err.message}`);
    }
  }
  if (!ADMIN_IDS.length) console.log('[feedback] ADMIN_ID не задан — уведомление некому отправить');

  if (delivered) {
    await ctx.reply('✅ Спасибо! Ваше сообщение отправлено администратору.', loadingKeyboard());
  } else {
    await ctx.reply('⚠️ Не удалось отправить сообщение администратору. Попробуйте позже.', loadingKeyboard());
  }
}

async function sendAdminReply(ctx, targetId, rawText) {
  const text = String(rawText || '').trim();
  const body = text.length > FEEDBACK_TEXT_LIMIT ? `${text.slice(0, FEEDBACK_TEXT_LIMIT)}…` : text;
  const message =
    '💬 <b>Ответ администратора на ваше сообщение:</b>\n' +
    `«${escapeHtml(body)}»`;
  try {
    await ctx.telegram.sendMessage(targetId, message, {
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...loadingKeyboard(),
    });
    await ctx.reply(`✅ Ответ отправлен пользователю (ID ${targetId}).`, loadingKeyboard());
  } catch (err) {
    await ctx.reply(`⚠️ Не удалось отправить ответ пользователю (ID ${targetId}): ${err.message}`);
  }
}

bot.start(async (ctx) => {
  await registerUser(ctx.from.id, ctx.from);
  const user = getUser(ctx.from.id);
  const text = user.myCorpus && user.myGroup
    ? `👋 С возвращением! Ваша группа: <b>${user.myGroup}</b>.\nКаждое утро в 7:00 присылаю изменения в её расписании, если они появятся.\nВыберите корпус:`
    : '👋 Привет! Это бот расписания ГАПОУ СО «АМТ».\nВыберите <b>корпус</b>, в котором учится ваша группа:';
  await sendMainMenu(ctx, text);
});

async function sendHelp(ctx) {
  const admin = ADMIN_IDS.includes(ctx.from.id)
    ? '\n\nКоманды админа:\n/announce текст — рассылка всем пользователям\n/users — список всех пользователей бота' +
      '\n\nОтвет на сообщение: нажмите «↩️ Ответить» под уведомлением или ответьте реплаем (свайпом) на него.'
    : '';
  await ctx.reply(
    'Команды:\n' +
      '/start — выбрать корпус и группу\n' +
      '/menu — меню выбора\n' +
      '/help — эта справка\n\n' +
      'Расписание берётся с сайта техникума и присылается текстом или картинкой.\n\n' +
      'Кнопки внизу экрана:\n' +
      '📅 Расписание — выбрать корпус, неделю и группу\n' +
      '⭐ Моя группа — сразу открыть расписание своей группы\n' +
      '🔔 Уведомления — включить или отключить утренние уведомления\n' +
      '💬 Вопросы, отзывы и предложения — написать администратору бота\n' +
      '❓ Помощь — эта справка\n\n' +
      'Чтобы получать уведомления об изменениях: выберите свою группу и нажмите «⭐ Сделать моей группой». ' +
      'Каждое утро в 7:00 бот проверяет расписание и присылает изменения, если они появились. ' +
      'Отключить уведомления можно кнопкой «🔕 Отключить уведомления».' +
      admin,
    replyExtra(),
  );
}

bot.help(async (ctx) => {
  await sendHelp(ctx);
});

bot.command('menu', async (ctx) => {
  await sendMainMenu(ctx, 'Выберите корпус:');
});

bot.command('announce', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id)) {
    console.log(`[announce] отказ: id ${ctx.from.id} не указан в ADMIN_ID (${ADMIN_IDS.join(',') || 'не задан'})`);
    return;
  }
  const text = String(ctx.payload || '').trim();
  if (!text) {
    await ctx.reply('Использование: /announce текст объявления (разошлётся всем пользователям бота).');
    return;
  }
  await ctx.reply('Рассылаю объявление всем пользователям…');
  try {
    const res = await broadcastAll({
      telegram: bot.telegram,
      text,
      log: (line) => console.log(line),
    });
    await ctx.reply(
      `Готово: отправлено ${res.sent} из ${res.total}` + (res.failed ? `, не доставлено ${res.failed} (заблокировали бота и т.п.).` : '.'),
    );
  } catch (err) {
    await ctx.reply(`Не удалось разослать: ${err.message}`);
  }
});

bot.command('users', async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id)) {
    console.log(`[users] отказ: id ${ctx.from.id} не указан в ADMIN_ID (${ADMIN_IDS.join(',') || 'не задан'})`);
    return;
  }
  const list = getAllUsers();
  const header =
    `👥 <b>Пользователи бота</b> (${list.length})\n` +
    `Хранилище: ${storageInfo()}\n` +
    `Подписчиков на утренние уведомления: ${list.filter((u) => u.myCorpus && u.myGroup).length}\n`;
  if (!list.length) {
    await ctx.reply(`${header}\nПользователей пока нет.`);
    return;
  }
  const lines = list.map((u, i) => {
    const name = [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
    const link = u.username ? `@${escapeHtml(u.username)}` : (name ? escapeHtml(name) : 'без имени');
    const details = [];
    if (u.corpus && u.group) details.push(`выбрано: ${escapeHtml(u.corpus)} / ${escapeHtml(u.group)}`);
    if (u.format) details.push(`формат: ${escapeHtml(u.format)}`);
    if (u.myCorpus && u.myGroup) details.push(`⭐ ${escapeHtml(u.myCorpus)} / ${escapeHtml(u.myGroup)}`);
    return `${i + 1}. <a href="tg://user?id=${escapeHtml(u.id)}">${link}</a> · ID ${escapeHtml(u.id)}` +
      (details.length ? `\n    ${details.join(' · ')}` : '');
  });
  const chunks = [];
  let current = header;
  for (const line of lines) {
    if (current.length + line.length + 2 > TELEGRAM_TEXT_LIMIT) {
      chunks.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) chunks.push(current);
  for (const chunk of chunks) {
    await ctx.reply(chunk, { parse_mode: 'HTML', disable_web_page_preview: true });
  }
});

bot.on('text', async (ctx) => {
  const text = String(ctx.message.text || '').trim();

  // Кнопки нижней клавиатуры.
  const navHandlers = {
    [NAV_LABELS.menu]: async () => {
      await sendMainMenu(ctx, 'Выберите корпус:');
    },
    [NAV_LABELS.myGroup]: async () => {
      await handleMyGroup(ctx);
    },
    [NAV_LABELS.notifications]: async () => {
      await handleNotifications(ctx);
    },
    [NAV_LABELS.feedback]: async () => {
      await startFeedback(ctx);
    },
    [NAV_LABELS.help]: async () => {
      await sendHelp(ctx);
    },
  };
  if (Object.prototype.hasOwnProperty.call(navHandlers, text)) {
    pendingFeedback.delete(ctx.from.id);
    pendingAdminReply.delete(ctx.from.id);
    await navHandlers[text]();
    return;
  }

  if (ADMIN_IDS.includes(ctx.from.id) && ctx.message.reply_to_message) {
    const ref = feedbackThreads.get(`${ctx.from.id}:${ctx.message.reply_to_message.message_id}`);
    if (ref) {
      await sendAdminReply(ctx, ref.userId, ctx.message.text);
      return;
    }
  }
  const pendingReply = pendingAdminReply.get(ctx.from.id);
  if (pendingReply) {
    pendingAdminReply.delete(ctx.from.id);
    if (Date.now() - pendingReply.ts > ADMIN_REPLY_TTL_MS) {
      await ctx.reply('Время ожидания ответа истекло. Нажмите «↩️ Ответить» под уведомлением ещё раз.');
      return;
    }
    await sendAdminReply(ctx, pendingReply.userId, ctx.message.text);
    return;
  }
  const requestedAt = pendingFeedback.get(ctx.from.id);
  if (requestedAt && Date.now() - requestedAt <= FEEDBACK_TTL_MS) {
    pendingFeedback.delete(ctx.from.id);
    await handleFeedback(ctx, ctx.message.text);
    return;
  }
  pendingFeedback.delete(ctx.from.id);
  await sendMainMenu(ctx, 'Выберите корпус:');
});

bot.action(/^fb_reply:(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id)) {
    await ctx.answerCbQuery('Ответить может только администратор бота').catch(() => {});
    return;
  }
  const userId = ctx.match[1];
  pendingAdminReply.set(ctx.from.id, { userId, ts: Date.now() });
  await ctx.answerCbQuery('Напишите ответ').catch(() => {});
  try {
    await ctx.editMessageReplyMarkup(adminReplyCancelKeyboard(userId).reply_markup);
  } catch {
    // сообщение могло быть удалено
  }
  await ctx.reply(
    `✍️ Напишите ответ для пользователя (ID ${userId}) — он придёт ему в Telegram как ответ администратора.`,
    adminReplyCancelKeyboard(userId),
  );
});

bot.action(/^fb_cancel:(\d+)$/, async (ctx) => {
  if (!ADMIN_IDS.includes(ctx.from.id)) {
    await ctx.answerCbQuery('Доступно только администратору').catch(() => {});
    return;
  }
  const userId = ctx.match[1];
  pendingAdminReply.delete(ctx.from.id);
  await ctx.answerCbQuery('Отменено').catch(() => {});
  try {
    await ctx.editMessageReplyMarkup(adminReplyActionsKeyboard(userId).reply_markup);
  } catch {
    // сообщение могло быть удалено
  }
});

bot.action('feedback', async (ctx) => {
  pendingFeedback.set(ctx.from.id, Date.now());
  await answerSafe(ctx, FEEDBACK_PROMPT, feedbackPromptKeyboard());
});

bot.action('feedback_cancel', async (ctx) => {
  pendingFeedback.delete(ctx.from.id);
  try {
    const corpora = await getCorpora();
    await answerSafe(ctx, 'Выберите корпус:', corpusKeyboard(corpora));
  } catch (err) {
    await answerSafe(ctx, `Ошибка: ${err.message}`);
  }
});

bot.action('start', async (ctx) => {
  try {
    const corpora = await getCorpora();
    await answerSafe(ctx, 'Выберите корпус:', corpusKeyboard(corpora));
  } catch (err) {
    await answerSafe(ctx, `Ошибка: ${err.message}`);
  }
});

bot.action(/^corpus:(.+)$/, async (ctx) => {
  const corpusId = ctx.match[1];
  try {
    const corpora = await getCorpora();
    const corpus = findCorpus(corpora, corpusId);
    if (!corpus) {
      await answerSafe(ctx, 'Корпус не найден. Нажмите /start');
      return;
    }
    await answerSafe(
      ctx,
      `🏫 <b>${corpus.title}</b>\nВыберите неделю:`,
      weeksKeyboard(corpus.id, corpus.weeks),
    );
  } catch (err) {
    await answerSafe(ctx, `Сайт техникума сейчас недоступен: ${err.message}`, loadingKeyboard());
  }
});

bot.action(/^week:([^:]+):(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
  const [, corpusId, start, end] = ctx.match;
  try {
    const corpora = await getCorpora();
    const corpus = findCorpus(corpora, corpusId);
    const week = corpus ? findWeek(corpus, start, end) : null;
    if (!corpus || !week) {
      await answerSafe(ctx, 'Неделя не найдена. Нажмите /start');
      return;
    }
    await ctx.answerCbQuery('Загружаю список групп…').catch(() => {});
    const sheets = await getWeekSheets(week);
    const user = getUser(ctx.from.id);
    const hint = user.myGroup && user.myCorpus === corpus.id
      ? `\nВаша группа по умолчанию: <b>${user.myGroup}</b>.`
      : (user.group ? `\nВ прошлый раз выбрана группа: <b>${user.group}</b>.` : '');
    await editOrReply(
      ctx,
      `📅 <b>${corpus.title}</b>\n${week.label}${hint}\nВыберите группу:`,
      groupsKeyboard(corpus.id, week, sheets),
    );
  } catch (err) {
    await answerSafe(ctx, `Не удалось загрузить расписание: ${err.message}`, loadingKeyboard());
  }
});

bot.action(/^group:(.+)$/, async (ctx) => {
  const payload = parseGroupPayload(ctx.match[1]);
  if (!payload) {
    await answerSafe(ctx, 'Не понял выбор. Нажмите /start');
    return;
  }
  const { corpusId, group, weekStart, weekEnd } = payload;
  const user = getUser(ctx.from.id);
  await setUser(ctx.from.id, { corpus: corpusId, group });
  const isDefault = user.myCorpus === corpusId && user.myGroup === group;
  const wish = user.format === 'text' ? 'текст' : user.format === 'image' ? 'картинку' : null;
  const text = `Группа <b>${group}</b>.\nВ каком виде прислать расписание?` + (wish ? ` (в прошлый раз вы выбирали ${wish})` : '');
  await answerSafe(ctx, text, formatKeyboard(corpusId, group, weekStart || '', weekEnd || '', isDefault));
});

bot.action(/^(mydef|unsub):(.+)$/, async (ctx) => {
  const kind = ctx.match[1];
  const payload = parseNotifyPayload(ctx.match[2]);
  if (!payload) {
    await answerSafe(ctx, 'Не понял кнопку. Нажмите /start');
    return;
  }
  const userId = ctx.from.id;
  const makeDefault = kind === 'mydef';
  await setUser(userId, makeDefault
    ? { myCorpus: payload.corpusId, myGroup: payload.group }
    : { myCorpus: null, myGroup: null });

  const kb = payload.view === 'res'
    ? resultKeyboard(payload.corpusId, payload.group, payload.format, payload.weekStart || '', payload.weekEnd || '', makeDefault)
    : formatKeyboard(payload.corpusId, payload.group, payload.weekStart || '', payload.weekEnd || '', makeDefault);

  try {
    await ctx.answerCbQuery(
      makeDefault
        ? `Группа ${payload.group} сохранена — каждое утро буду присылать изменения`
        : 'Уведомления об изменениях отключены',
    );
  } catch {
    // запрос мог устареть
  }
  try {
    await ctx.editMessageReplyMarkup(kb.reply_markup);
  } catch {
    // сообщение могло быть удалено или не изменялось
  }
});

async function sendSchedule(ctx, corpusId, group, format, weekStart, weekEnd) {
  const userId = ctx.from.id;
  const corpora = await getCorpora();
  const corpus = findCorpus(corpora, corpusId);
  if (!corpus) throw new Error('Корпус не найден');
  const week = (weekStart && (findWeek(corpus, weekStart, weekEnd || weekStart) || { start: weekStart, end: weekEnd || weekStart, label: '' })) || corpus.weeks[0];
  if (!week) throw new Error('На сайте нет расписания для этого корпуса');

  const sheets = await getWeekSheets(week);
  const schedule = sheets.find((s) => s.group === group);
  if (!schedule) {
    throw new Error(`Группа «${group}» не найдена в расписании на эту неделю. Нажмите «Другая неделя» и выберите группу заново.`);
  }

  const meta = {
    corpusTitle: corpus.title,
    weekStart: week.start,
    weekEnd: week.end,
    weekLabel: week.label,
    weekRange: formatWeekRange(week.start, week.end),
  };
  const user = getUser(userId);
  const isDefault = user.myCorpus === corpusId && user.myGroup === group;
  const keyboard = resultKeyboard(corpusId, group, format, week.start, week.end, isDefault);

  if (format === 'image') {
    const png = renderScheduleImage(schedule, meta);
    await ctx.replyWithPhoto(
      { source: png, filename: `${group}_${week.start}.png` },
      { caption: `${group} · ${corpus.title} · ${week.label}`, ...keyboard },
    );
  } else {
    const html = renderScheduleText(schedule, meta);
    const text = html.length <= TELEGRAM_TEXT_LIMIT ? html : html.slice(0, TELEGRAM_TEXT_LIMIT) + '\n…';
    await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
  }
  await setUser(userId, { corpus: corpusId, group, format });
}

bot.action(/^fmt:(.+)$/, async (ctx) => {
  const payload = parseFmtPayload(ctx.match[1]);
  if (!payload || !['text', 'image'].includes(payload.format)) {
    await answerSafe(ctx, 'Не понял формат. Нажмите /start');
    return;
  }
  try {
    await ctx.answerCbQuery('Готовлю расписание…').catch(() => {});
    await sendSchedule(ctx, payload.corpusId, payload.group, payload.format, payload.weekStart, payload.weekEnd);
  } catch (err) {
    await ctx.reply(`Не получилось: ${err.message}`, loadingKeyboard()).catch(() => {});
  }
});

bot.catch((err, ctx) => {
  console.error('Ошибка бота:', err);
  if (ctx && ctx.reply) {
    ctx.reply('Что-то пошло не так. Попробуйте /start').catch(() => {});
  }
});

// На Render сервис должен слушать порт из PORT; локально PORT не задан — сервер не поднимается.
startHealthServer();

console.log(`Админ-команды /announce и /users: ${ADMIN_IDS.length ? `включены (ADMIN_ID: ${ADMIN_IDS.join(', ')})` : 'выключены — не задан ADMIN_ID'}`);

await initUsers();
console.log(`Сохранено пользователей для рассылки: ${getAllUserIds().length} (хранилище: ${storageInfo()})`);

startMorningScheduler(bot);

bot.launch().then(
  () => {
    console.log('Бот запущен. Нажмите Ctrl+C, чтобы остановить.');
  },
  (err) => {
    console.error('Не удалось запустить бота. Проверьте BOT_TOKEN и доступ к api.telegram.org:', err.message);
    process.exit(1);
  },
);

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
