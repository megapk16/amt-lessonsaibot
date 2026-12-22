import http from 'node:http';

/**
 * Небольшой HTTP-сервер для Render (Web Service).
 * Render ждёт, что сервис слушает порт из переменной PORT и отвечает на запросы;
 * сам бот работает через long polling и входящие запросы ему не нужны.
 * Пинг этого адреса (например, UptimeRobot раз в 5 минут) не даёт бесплатному
 * инстансу Render заснуть.
 */
export function startHealthServer() {
  const port = Number(process.env.PORT || 0);
  if (!port) return null;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Health-сервер слушает порт ${port}`);
  });
  return server;
}
