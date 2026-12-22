import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

dotenv.config({ path: path.join(ROOT, '.env') });

export const ROOT_DIR = ROOT;
export const DATA_DIR = path.join(ROOT, 'data');
export const CACHE_DIR = path.join(ROOT, 'cache');
export const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
export const USERS_FILE = path.join(DATA_DIR, 'users.json');

// Строка подключения к Postgres (Neon/Supabase и т.п.). Если не задана — пользователи
// хранятся во временном файле data/users.json (сбрасывается на Render после передеплоя).
export const DATABASE_URL = process.env.DATABASE_URL || '';

export const BOT_TOKEN = process.env.BOT_TOKEN || '';
// Telegram ID администратора(ов) для команды /announce (несколько — через запятую)
export const ADMIN_IDS = String(process.env.ADMIN_IDS || process.env.ADMIN_ID || '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => /^\d+$/.test(s))
  .map(Number);
export const CACHE_TTL_MS = Number(process.env.CACHE_TTL_MIN || 30) * 60 * 1000;
export const PAGE_TTL_MS = Number(process.env.PAGE_TTL_MIN || 10) * 60 * 1000;

export function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}
