import { MOBILE_USER_AGENT } from './constants.js';

const DISPATCHER_URL = 'https://cloud.mail.ru/api/v2/dispatcher?api=2';

async function getDispatcher() {
  const res = await fetch(DISPATCHER_URL, {
    headers: { 'User-Agent': MOBILE_USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`dispatcher Mail.ru ответил ${res.status}`);
  const data = await res.json();
  return data?.body || {};
}

export function weblinkFromUrl(url) {
  const m = /cloud\.mail\.ru\/public\/([A-Za-z0-9]+\/[A-Za-z0-9]+)/.exec(url || '');
  return m ? m[1] : null;
}

async function downloadOnce(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': MOBILE_USER_AGENT },
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('Скачанный файл не похож на xlsx (нет сигнатуры ZIP)');
  }
  return buf;
}

/** Скачивает публичный файл Mail.ru без входа в аккаунт. Возвращает Buffer с xlsx. */
export async function downloadPublicXlsx(url) {
  const weblink = weblinkFromUrl(url);
  if (!weblink) throw new Error('Ссылка не похожа на публичную ссылку cloud.mail.ru');
  const dispatcher = await getDispatcher();
  const bases = [];
  const get = dispatcher.weblink_get?.[0]?.url;
  if (get) bases.push(`${get.replace(/\/$/, '')}/${weblink}`);
  const view = dispatcher.weblink_view?.[0]?.url;
  if (view) bases.push(`${view.replace(/\/$/, '')}/${weblink}`);

  let lastError = null;
  for (const base of bases) {
    try {
      return await downloadOnce(base);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Не удалось скачать файл с Mail.ru: ${lastError ? lastError.message : 'нет доступных ссылок'}`);
}
