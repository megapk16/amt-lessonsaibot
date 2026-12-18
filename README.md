# Бот расписания ГАПОУ СО «АМТ»

Telegram-бот, который берёт расписание с сайта техникума ([xn--80awdy.xn--p1ai/raspisanie](https://xn--80awdy.xn--p1ai/raspisanie/)) и присылает его по выбору:
корпус → неделя → группа → **текст или светлая картинка**.

## Что умеет

- Два корпуса: «Главный» и «Первый» — список берётся с сайта автоматически.
- Выбор недели (8 ближайших, текущая помечается).
- Выбор группы (все группы недели — это листы Excel-таблицы).
- Два формата: текст (HTML-сообщение) или PNG-картинка «день за днём».
- Кнопки «Другая неделя», «Меню», переключение формата в один клик.
- Кэш на 30 минут (таблицы не скачиваются заново на каждый запрос).

## Как это работает

1. `src/site.js` читает страницу `/raspisanie/`, находит разделы «Главный корпус» / «Первый корпус»
   и ссылки на недели вида `Расписание занятий с 12.10.2026 — 17.10.2026`.
2. `src/mailru.js` скачивает `.xlsx` по публичной ссылке `cloud.mail.ru/public/...`
   **без входа в аккаунт** (через `cloud.mail.ru/api/v2/dispatcher` → `weblink_get`).
3. `src/schedule.js` разбирает листы: на каждом листе одна группа, шапка с днями недели,
   объединённые ячейки предметов/кабинетов/преподавателей, строки «ОБЕД».
   Опечатки в датах (например, «03.12» вместо «30.12») исправляются по подписи недели.
4. `src/render-text.js` — текст для Telegram, `src/render-image.js` — светлая картинка (Canvas).
5. `src/index.js` — интерфейс: инлайн-кнопки, команды `/start`, `/menu`, `/help`.

## Запуск

Нужен Node.js 20+ и токен от [@BotFather](https://t.me/BotFather).

```bash
npm install
copy .env.example .env
# вписать BOT_TOKEN в .env
npm start
```

Проверка без токена (сайт → скачивание → парсинг → рендер):

```bash
npm run smoke                     # создаст PNG/HTML в системной папке temp/gigatool/smoke
```

## Деплой на Render (бесплатно)

Бот работает через long polling, но для Render добавлен маленький HTTP-сервер (`src/health.js`):
если задана переменная `PORT`, он отвечает `ok` на `/` — это нужно, чтобы Render считал сервис
веб-сервисом. Токен и остальные настройки — через переменные окружения Render (файл `.env` не нужен).

1. Загрузите проект в репозиторий GitHub (`src/`, `assets/`, `package.json`, `package-lock.json`, `.gitignore`, `.env.example`, `scripts/`, `README.md`; `node_modules` и `.env` не нужны).
2. Render → **New → Web Service** → подключите репозиторий.
3. Настройки:
   - Runtime: **Node**
   - Build Command: `npm ci --omit=dev` (или `npm install`)
   - Start Command: `npm start`
   - Instance Type: **Free**
   - Environment Variable: `BOT_TOKEN` = токен от BotFather
   - (если нужно) `NODE_VERSION` = `22`
4. **Create Web Service**. В логах должны появиться строки `Health-сервер слушает порт ...` и `Бот запущен`.
5. Бесплатный Web Service Render засыпает через 15 минут без входящих запросов. Чтобы бот не спал,
   пингуйте его адрес `https://<имя-сервиса>.onrender.com/` каждые 5 минут бесплатным монитором
   (UptimeRobot, cron-job.org). Альтернатива — платный Background Worker (не засыпает).

## Структура

```
src/
  index.js        обработчики Telegram (Telegraf)
  site.js         парсер страницы расписания
  mailru.js       скачивание xlsx по публичной ссылке Mail.ru
  schedule.js     разбор Excel-листов в структуру расписания
  render-text.js  текст расписания (HTML)
  render-image.js картинка расписания (PNG)
  cache.js        кэш недель и списка недель
  keyboards.js    клавиатуры
  users.js        сохранение выбранного корпуса/группы
  resolve.js      поиск корпуса/недели
  config.js       переменные окружения, пути
assets/fonts/     шрифт PT Sans (OFL)
scripts/          smoke-тесты и отладочные скрипты
```
