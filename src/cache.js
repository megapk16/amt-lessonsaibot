import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_TTL_MS, CACHE_DIR, PAGE_TTL_MS, ensureDirs } from './config.js';
import { fetchSchedulePage } from './site.js';
import { downloadPublicXlsx, weblinkFromUrl } from './mailru.js';
import { filterSheetsForWeek, parseWorkbookBuffer } from './schedule.js';

let pageCache = { ts: 0, corpora: null };
let pagePromise = null;

const weekCache = new Map(); // url -> { ts, sheets }
const weekPromises = new Map();

export async function getCorpora(force = false) {
  const now = Date.now();
  if (!force && pageCache.corpora && now - pageCache.ts < PAGE_TTL_MS) return pageCache.corpora;
  if (pagePromise) return pagePromise;
  pagePromise = (async () => {
    try {
      const corpora = await fetchSchedulePage();
      pageCache = { ts: Date.now(), corpora };
      return corpora;
    } finally {
      pagePromise = null;
    }
  })();
  return pagePromise;
}

function cacheKeyForWeek(week) {
  return weblinkFromUrl(week.url) || week.url;
}

/** Возвращает распарсенные листы недели (с кешированием и загрузкой файла с Mail.ru). */
export async function getWeekSheets(week, force = false) {
  const key = cacheKeyForWeek(week);
  const now = Date.now();
  const cached = weekCache.get(key);
  if (!force && cached && now - cached.ts < CACHE_TTL_MS) return cached.sheets;
  if (weekPromises.has(key)) return weekPromises.get(key);

  const promise = (async () => {
    try {
      const buffer = await downloadPublicXlsx(week.url);
      const { sheets } = await parseWorkbookBuffer(buffer, {
        weekStart: week.start,
        weekEnd: week.end && week.end !== week.start ? week.end : null,
      });
      const filtered = filterSheetsForWeek(sheets, week.start, week.end);
      const result = filtered.length > 0 ? filtered : sheets.filter((s) => !s.error);
      weekCache.set(key, { ts: Date.now(), sheets: result });
      return result;
    } finally {
      weekPromises.delete(key);
    }
  })();
  weekPromises.set(key, promise);
  return promise;
}

export function getCachedWeekSheets(week) {
  const cached = weekCache.get(cacheKeyForWeek(week));
  return cached ? cached.sheets : null;
}

export function clearPageCache() {
  pageCache = { ts: 0, corpora: null };
}

export function clearAllCaches() {
  pageCache = { ts: 0, corpora: null };
  weekCache.clear();
}

/** Дополнительно сбрасывает сырые xlsx-файлы на диск (для отладки/сравнения). */
export function saveDebugXlsx(week, buffer) {
  try {
    ensureDirs();
    const name = (weblinkFromUrl(week.url) || 'week').replace('/', '_') + '.xlsx';
    fs.writeFileSync(path.join(CACHE_DIR, name), buffer);
  } catch {
    // ignore
  }
}

export function cacheKey(week) {
  return cacheKeyForWeek(week);
}

export function shortHash(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 10);
}
