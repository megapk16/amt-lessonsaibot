import { Telegraf } from 'telegraf';
import { ADMIN_IDS, BOT_TOKEN } from './config.js';
import { getCorpora, getWeekSheets } from './cache.js';
import { findCorpus, findWeek } from './resolve.js';
import { getAllUserIds, getUser, registerUser, setUser } from './users.js';
import { broadcastAll } from './broadcast.js';
import { renderScheduleText, formatWeekRange } from './render-text.js';
import { renderScheduleImage } from './render-image.js';
import { startHealthServer } from './health.js';
import { startMorningScheduler } from './changes.js';
import {
  corpusKeyboard,
  formatKeyboard,
  groupsKeyboard,
  loadingKeyboard,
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

// Запоминаем каждого, кто пишет боту или жмёт кнопки: /start, выбор корпуса/недели/группы,
// получение расписания и т.д. — все они попадут в рассылку объявлений.
bot.use((ctx, next) => {
  if (ctx.from && !ctx.from.is_bot) registerUser(ctx.from.id);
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

async function sendMainMenu(ctx, text) {
  let corpora;
  try {
    corpora = await getCorpora();
  } catch (err) {
    await ctx.reply(`Сайт техникума сейчас недоступен: ${err.message}. Попробуйте позже.`);
    return;
  }
  await ctx.reply(text, { parse_mode: 'HTML', ...corpusKeyboard(corpora) });
}

bot.start(async (ctx) => {
  registerUser(ctx.from.id);
  const user = getUser(ctx.from.id);
  const text = user.myCorpus && user.myGroup
    ? `👋 С возвращением! Ваша группа: <b>${user.myGroup}</b>.\nКаждое утро в 7:00 присылаю изменения в её расписании, если они появятся.\nВыберите корпус:`
    : '👋 Привет! Это бот расписания ГАПОУ СО «АМТ».\nВыберите <b>корпус</b>, в котором учится ваша группа:';
  await sendMainMenu(ctx, text);
});

bot.help(async (ctx) => {
  await ctx.reply(
    'Команды:\n' +
      '/start — выбрать корпус и группу\n' +
      '/menu — меню выбора\n' +
      '/help — эта справка\n\n' +
      'Расписание берётся с сайта техникума и присылается текстом или картинкой.\n\n' +
      'Чтобы получать уведомления об изменениях: выберите свою группу и нажмите «⭐ Сделать моей группой». ' +
      'Каждое утро в 7:00 бот проверяет расписание и присылает изменения, если они появились. ' +
      'Отключить уведомления можно кнопкой «🔕 Отключить уведомления».',
  );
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

bot.on('text', async (ctx) => {
  await sendMainMenu(ctx, 'Выберите корпус:');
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
  setUser(ctx.from.id, { corpus: corpusId, group });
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
  setUser(userId, makeDefault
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
  setUser(userId, { corpus: corpusId, group, format });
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

console.log(`Админ-команда /announce: ${ADMIN_IDS.length ? `включена (ADMIN_ID: ${ADMIN_IDS.join(', ')})` : 'выключена — не задан ADMIN_ID'}`);
console.log(`Сохранено пользователей для рассылки: ${getAllUserIds().length}`);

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
