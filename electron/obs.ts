import { createServer, type Server as HttpServer, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { app } from 'electron';
import { getCats, getSettings } from './store.js';
import type { InputEvent } from './types.js';

const clients = new Set<ServerResponse>();
let server: HttpServer | null = null;
let privateMode = true;
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
};

function emit(type: string, data: unknown): void {
  if (!clients.size) return;
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) client.write(payload);
}
export function obsInput(event: InputEvent): void { if (!privateMode) emit('input', event); }
export function obsPrivacy(active: boolean): void { privateMode = active; emit('privacy', { on: active }); }
export function obsState(): void { emit('settings', getSettings()); emit('cats', getCats()); }

export async function startObs(): Promise<void> {
  if (server) return;
  const root = join(app.getAppPath(), 'dist');
  server = createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:27421' && req.headers.host !== 'localhost:27421') {
      res.writeHead(403).end(); return;
    }
    if (req.url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      clients.add(res);
      res.write(`event: settings\ndata: ${JSON.stringify(getSettings())}\n\n`);
      res.write(`event: cats\ndata: ${JSON.stringify(getCats())}\n\n`);
      res.write(`event: privacy\ndata: ${JSON.stringify({ on: privateMode })}\n\n`);
      req.on('close', () => clients.delete(res));
      return;
    }
    const path = req.url === '/obs' ? '/obs.html' : req.url?.split('?')[0] ?? '';
    if (!path.startsWith('/assets/') && path !== '/obs.html') { res.writeHead(404).end(); return; }
    const file = normalize(join(root, path.slice(1)));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    try {
      res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': 'http://127.0.0.1:27421' });
      res.end(readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  try { await new Promise<void>((resolve, reject) => server!.once('error', reject).listen(27421, '127.0.0.1', resolve)); }
  catch (error) { server = null; throw error; }
}

export async function stopObs(): Promise<void> {
  for (const client of clients) client.end();
  clients.clear();
  const old = server; server = null;
  if (old) await new Promise<void>(resolve => old.close(() => resolve()));
}
