import { getAllUserIds } from './users.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function errorInfo(err) {
  const response = err && err.response;
  const code = response && response.error_code ? response.error_code : null;
  const description = (response && response.description) || (err && err.description) || (err && err.message) || String(err);
  const retryAfter = response && response.parameters && Number(response.parameters.retry_after);
  return { code, description, retryAfter: Number.isFinite(retryAfter) ? retryAfter : null };
}

function splitMessage(text, maxLen = 4000) {
  const s = String(text || '');
  if (s.length <= maxLen) return [s];
  const chunks = [];
  let rest = s;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf('\n', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf(' ', maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    chunks.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).replace(/^\s+/, '');
  }
  if (rest.trim()) chunks.push(rest);
  return chunks;
}

/**
 * Рассылает текст всем сохранённым пользователям бота.
 * Умеет пережидать флуд-лимит Telegram (429) и пропускать заблокировавших бота.
 */
export async function broadcastAll({
  telegram,
  text,
  parseMode = null,
  dryRun = false,
  onlyId = null,
  delayMs = 45,
  log = () => {},
}) {
  let ids = getAllUserIds();
  if (onlyId != null) ids = [String(onlyId)];

  const result = { total: ids.length, sent: 0, failed: 0, errors: [], dryRun };
  const extra = parseMode ? { parse_mode: parseMode } : undefined;
  const chunks = splitMessage(text);

  async function sendTo(id) {
    for (const chunk of chunks) {
      try {
        await telegram.sendMessage(id, chunk, extra);
      } catch (err) {
        const info = errorInfo(err);
        if (info.code === 429 && info.retryAfter && info.retryAfter <= 120) {
          await sleep((info.retryAfter + 1) * 1000);
          await telegram.sendMessage(id, chunk, extra);
        } else {
          throw err;
        }
      }
      if (delayMs > 0) await sleep(delayMs);
    }
  }

  for (const id of ids) {
    if (dryRun) {
      result.sent += 1;
      log(`[dry-run] отправил бы ${id}`);
      continue;
    }
    try {
      await sendTo(id);
      result.sent += 1;
    } catch (err) {
      const info = errorInfo(err);
      result.failed += 1;
      result.errors.push({ id, ...info });
      log(`[broadcast] ${id}: ${info.code || ''} ${info.description}`.trim());
    }
  }
  return result;
}
