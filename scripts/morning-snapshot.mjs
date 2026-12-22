import { runMorningSnapshot, formatChangesMessage, zonedClock } from '../src/changes.js';
import { initUsers } from '../src/users.js';

await initUsers();

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const force = args.has('--force');

console.log('Дата по Екатеринбургу:', zonedClock().date, dryRun ? '(dry-run, без сохранения)' : '');

const res = await runMorningSnapshot({ bot: null, dryRun, force });

if (res.skipped) {
  console.log('Снимок на сегодня уже сделан и уведомления отправлены. Для повтора добавьте --force.');
  process.exit(0);
}
if (res.empty) {
  console.log('Текущей недели на сайте нет — снимок не делался.');
  process.exit(0);
}

console.log('Предыдущий снимок:', res.prevDate || 'нет (это первый снимок, сравнивать не с чем)');
console.log('Файл снимка:', `data/snapshots/${res.date}.json`);
console.log('Изменений по группам:', res.changes.size);

for (const [, change] of res.changes) {
  console.log('\n' + '─'.repeat(60));
  console.log(formatChangesMessage(change).replace(/<[^>]+>/g, ''));
}
