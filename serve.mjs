// معاينة محلية: node serve.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
createServer(async (_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(await readFile(new URL('./docs/index.html', import.meta.url))); }).listen(4173, '127.0.0.1');
