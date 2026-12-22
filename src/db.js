import pg from 'pg';
import { DATABASE_URL } from './config.js';

const { Pool } = pg;

let pool = null;
let ready = null;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS bot_users (
    id BIGINT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    last_name TEXT,
    corpus TEXT,
    group_name TEXT,
    format TEXT,
    my_corpus TEXT,
    my_group TEXT,
    created_at TIMESTAMPTZ DEFAULT now(),
    updated_at TIMESTAMPTZ DEFAULT now()
  );
`;

/** Включает ли бот работу через базу данных (задан ли DATABASE_URL). */
export function isDbEnabled() {
  return Boolean(DATABASE_URL);
}

/**
 * Убирает из строки подключения параметры sslmode/sslrootcert/sslkey/sslcert.
 * В новых версиях pg они трансформируются в режим verify-full и перекрывают наш
 * явный `ssl`, а также выдают предупреждение. SSL включаем сами через опцию `ssl`.
 */
function sanitizeConnectionString(url) {
  try {
    const u = new URL(url);
    for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'sslcompression']) {
      u.searchParams.delete(k);
    }
    return u.toString();
  } catch {
    return url;
  }
}

/** Инициализирует пул соединений и создаёт таблицу (идемпотентно). */
export async function initDb() {
  if (ready) return ready;
  ready = (async () => {
    if (!isDbEnabled()) {
      console.log('База данных не подключена (DATABASE_URL не задан) — пользователи в data/users.json.');
      return;
    }
    const host = (() => {
      try {
        return new URL(DATABASE_URL).hostname;
      } catch {
        return '';
      }
    })();
    const isLocal = /(localhost|127\.0\.0\.1|::1)/.test(host);
    pool = new Pool({
      connectionString: sanitizeConnectionString(DATABASE_URL),
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 3,
      connectionTimeoutMillis: 10000,
    });
    await pool.query('SELECT 1');
    console.log(`Postgres доступен (${host || 'хост не определён'}): создаю таблицу…`);
    await pool.query(SCHEMA);
    console.log('Postgres подключен: пользователи будут храниться в базе (bot_users).');
  })().catch((err) => {
    console.error(
      `Не удалось подключиться к базе: ${err && err.message ? err.message : err}\n` +
        'Проверьте DATABASE_URL и доступность базы. Бот продолжит работать без персистентного хранилища.',
    );
    pool = null;
    throw err;
  });
  return ready;
}

/** Загружает всех пользователей из базы. */
export async function loadUsersFromDb() {
  if (!pool) return [];
  const res = await pool.query(
    `SELECT id, username, first_name, last_name, corpus, group_name, format, my_corpus, my_group,
            created_at, updated_at
       FROM bot_users`,
  );
  return res.rows;
}

function iso(v) {
  return v ? new Date(v).toISOString() : null;
}

/** Мапит строку из БД в объект знакомого формата (как в users.js). */
export function rowToUser(row) {
  return {
    id: String(row.id),
    username: row.username || null,
    firstName: row.first_name || null,
    lastName: row.last_name || null,
    corpus: row.corpus || null,
    group: row.group_name || null,
    format: row.format || null,
    myCorpus: row.my_corpus || null,
    myGroup: row.my_group || null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

/** Читает массив пользователей как { [id]: user }. */
export async function fetchUsers() {
  const rows = await loadUsersFromDb();
  const map = {};
  for (const row of rows) map[rowToUser(row).id] = rowToUser(row);
  return map;
}

/**
 * Создаёт пользователя или обновляет существующего.
 * @param {{id:string, username:string|null, firstName:string|null, lastName:string|null,
 *          corpus:string|null, group:string|null, format:string|null,
 *          myCorpus:string|null, myGroup:string|null}} user
 */
export async function saveUserToDb(user) {
  if (!pool) return;
  if (!user || user.id == null) return;
  await pool.query(
    `INSERT INTO bot_users (id, username, first_name, last_name, corpus, group_name, format, my_corpus, my_group)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       username = EXCLUDED.username,
       first_name = EXCLUDED.first_name,
       last_name = EXCLUDED.last_name,
       corpus = EXCLUDED.corpus,
       group_name = EXCLUDED.group_name,
       format = EXCLUDED.format,
       my_corpus = EXCLUDED.my_corpus,
       my_group = EXCLUDED.my_group,
       updated_at = now()`,
    [
      user.id,
      user.username || null,
      user.firstName || null,
      user.lastName || null,
      user.corpus || null,
      user.group || null,
      user.format || null,
      user.myCorpus || null,
      user.myGroup || null,
    ],
  );
}

/** Закрывает пул (для скриптов). */
export async function closeDb() {
  if (pool) await pool.end();
  pool = null;
  ready = null;
}