import fs from 'node:fs';
import { USERS_FILE, ensureDirs } from './config.js';

let users = {};
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(USERS_FILE)) {
      users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) || {};
    }
  } catch {
    users = {};
  }
}

function save() {
  try {
    ensureDirs();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2), 'utf8');
  } catch {
    // не роняем бота из-за проблем с диском
  }
}

export function getUser(id) {
  load();
  const u = users[String(id)] || {};
  return {
    corpus: u.corpus || null,
    group: u.group || null,
    format: u.format || null,
    myCorpus: u.myCorpus || null,
    myGroup: u.myGroup || null,
  };
}

export function setUser(id, patch) {
  load();
  const key = String(id);
  users[key] = { ...(users[key] || {}), ...patch };
  save();
  return users[key];
}

/** Пользователи, выбравшие группу по умолчанию (им приходят утренние уведомления). */
export function getSubscribers() {
  load();
  const list = [];
  for (const [id, u] of Object.entries(users)) {
    if (u && u.myCorpus && u.myGroup) list.push({ id, corpus: u.myCorpus, group: u.myGroup });
  }
  return list;
}

/** Запоминает, что пользователь запускал бота (для рассылки объявлений). */
export function registerUser(id) {
  load();
  const key = String(id);
  if (!users[key]) {
    users[key] = {};
    save();
  }
}

/** ID всех пользователей, которые когда-либо запускали бота / выбирали группу. */
export function getAllUserIds() {
  load();
  return Object.keys(users).filter((id) => /^\d+$/.test(id));
}
