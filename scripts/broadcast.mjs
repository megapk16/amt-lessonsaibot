import fs from 'node:fs';
import { Telegram } from 'telegraf';
import { BOT_TOKEN } from '../src/config.js';
import { broadcastAll } from '../src/broadcast.js';
import { initUsers } from '../src/users.js';

const args = process.argv.slice(2);
let text = '';
let dryRun = false;
let html = false;
let onlyId = null;

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dry-run') dryRun = true;
  else if (a === '--html') html = true;
  else if (a === '--test') onlyId = Number(args[++i]);
  else if (a === '--file') text = fs.readFileSync(args[++i], 'utf8');
  else text = text ? `${text} ${a}` : a;
}

text = String(text || '').trim();
if (!text) {
  console.error('Укажите текст объявления:\n  npm run broadcast -- "Текст объявления"\n  npm run broadcast -- --file announcement.txt');
  process.exit(1);
}
if (!dryRun && !BOT_TOKEN) {
  console.error('Не задан BOT_TOKEN (файл .env или переменная окружения).');
  process.exit(1);
}

const telegram = new Telegram(BOT_TOKEN || 'dry-run');
await initUsers();
const res = await broadcastAll({
  telegram,
  text,
  parseMode: html ? 'HTML' : null,
  dryRun,
  onlyId,
  log: (line) => console.log(line),
});

console.log(
  `${dryRun ? 'Проверка (dry-run)' : 'Рассылка'}: пользователей ${res.total}, отправлено ${res.sent}, ошибок ${res.failed}.`,
);
if (res.failed) {
  const blocked = res.errors.filter((e) => e.code === 403).length;
  console.log(`Из них заблокировали бота (403): ${blocked}.`);
}
