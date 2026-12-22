import fs from 'node:fs';
import { USERS_FILE, ensureDirs, DATABASE_URL } from './config.js';
import { fetchUsers, initDb, saveUserToDb } from './db.js';

let users = {};
let loaded = false;

/** Загружает пользователей: из Postgres — если задан DATABASE_URL, иначе из JSON-файла. */
export async function initUsers() {
  if (loaded) return;
  loaded = true;
  if (DATABASE_URL) {
    try {
      await initDb();
      users = await fetchUsers();
    } catch (err) {
      console.error(
        `Не удалось подключиться к базе или получить пользователей: ${err && err.message ? err.message : err}. ` +
          'Бот продолжит работу; пользователи из базы станут доступны после восстановления соединения.',
      );
    }
  } else {
    try {
      if (fs.existsSync(USERS_FILE)) {
        users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) || {};
      }
    } catch {
      users = {};
    }
  }
}

/** Персистит одного пользователя (в БД или в JSON-файл как фолбэк). */
async function persist(user) {
  if (DATABASE_URL) {
    try {
      await saveUserToDb(user);
    } catch {
      // база может быть временно недоступна — не роняем бота
    }
    return;
  }
  try {
    ensureDirs();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
  } catch {
    // не роняем бота из-за проблем с диском
  }
}

function loadSync() {
  if (!loaded) {
    // Должно быть вызвано initUsers() на старте; здесь только подстраховка для чтения.
    try {
      if (fs.existsSync(USERS_FILE)) {
        users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) || {};
      }
    } catch {
      users = {};
    }
    loaded = true;
  }
}

function keysOf(u) {
  return {
    corpus: u.corpus || null,
    group: u.group || null,
    format: u.format || null,
    myCorpus: u.myCorpus || null,
    myGroup: u.myGroup || null,
  };
}

/** Синхронное чтение текущего состояния пользователя (после initUsers). */
export function getUser(id) {
  loadSync();
  const u = users[String(id)] || {};
  return keysOf(u);
}

/** Обновляет состояние пользователя и сохраняет его. */
export async function setUser(id, patch) {
  loadSync();
  const key = String(id);
  const prev = users[key] || {};
  const next = { ...prev, ...patch };
  if (
    prev.corpus === next.corpus &&
    prev.group === next.group &&
    prev.format === next.format &&
    prev.myCorpus === next.myCorpus &&
    prev.myGroup === next.myGroup
  ) {
    return next;
  }
  users[key] = next;
  await persist({ ...next, id: key });
  return users[key];
}

/** Пользователи, выбравшие группу по умолчанию (им приходят утренние уведомления). */
export function getSubscribers() {
  loadSync();
  const list = [];
  for (const [id, u] of Object.entries(users)) {
    if (u && u.myCorpus && u.myGroup) list.push({ id, corpus: u.myCorpus, group: u.myGroup });
  }
  return list;
}

/**
 * Запоминает, что пользователь запускал бота (для рассылки объявлений).
 * @param {number} id Telegram ID
 * @param {{username?:string, first_name?:string, last_name?:string}} [from] профиль из ctx.from
 */
export async function registerUser(id, from) {
  loadSync();
  const key = String(id);
  const existing = users[key];
  if (!existing) {
    const user = {
      id: key,
      username: (from && from.username) || null,
      firstName: (from && from.first_name) || null,
      lastName: (from && from.last_name) || null,
    };
    users[key] = user;
    await persist(user);
    return;
  }
  // Обновляем профиль, если он поменялся (username/имя) — иначе не пишем в базу.
  const patch = {
    username: (from && from.username) || existing.username || null,
    firstName: (from && from.first_name) || existing.firstName || null,
    lastName: (from && from.last_name) || existing.lastName || null,
  };
  if (patch.username !== existing.username || patch.firstName !== existing.firstName || patch.lastName !== existing.lastName) {
    const next = { ...existing, ...patch, id: key };
    users[key] = next;
    await persist(next);
  }
}

/** ID всех пользователей, которые когда-либо запускали бота / выбирали группу. */
export function getAllUserIds() {
  loadSync();
  return Object.keys(users).filter((id) => /^\d+$/.test(id));
}

/** Все пользователи с профилем и состоянием, сортировка по времени добавления (createdAt пустое — последними). */
export function getAllUsers() {
  loadSync();
  return Object.entries(users)
    .filter(([id]) => /^\d+$/.test(id))
    .map(([id, u]) => ({ id, ...keysOf(u), ...userProfile(u) }))
    .sort((a, b) => {
      const da = createdAtMs(a), db = createdAtMs(b);
      if (da === db) return String(a.id).localeCompare(String(b.id));
      return da - db;
    });
}

function userProfile(u) {
  return {
    username: u.username || null,
    firstName: u.firstName || null,
    lastName: u.lastName || null,
    createdAt: u.createdAt || null,
  };
}

function createdAtMs(u) {
  if (!u.createdAt) return Number.POSITIVE_INFINITY;
  const t = Date.parse(u.createdAt);
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

/** Информация о хранилище для /users и логов. */
export function storageInfo() {
  return DATABASE_URL ? 'postgres' : 'json';
}